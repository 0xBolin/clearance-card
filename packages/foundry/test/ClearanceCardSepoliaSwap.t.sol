// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { ClearanceCard } from "../contracts/ClearanceCard.sol";
import { MockIdentityVerifier } from "../contracts/identity/MockIdentityVerifier.sol";
import { IIdentityVerifier } from "../contracts/interfaces/IIdentityVerifier.sol";

interface IQuoterV2 {
    struct QuoteExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint24 fee;
        uint160 sqrtPriceLimitX96;
    }

    function quoteExactInputSingle(QuoteExactInputSingleParams memory params)
        external
        returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate);
}

interface ISwapRouter02 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}

interface IERC20Balance {
    function balanceOf(address account) external view returns (uint256);
}

/// @notice Forks live Sepolia and swaps 0.01 WETH for USDC through the official SwapRouter02.
/// Identity is still the local mock so the test does not depend on a particular ENS name.
/// The pool, the quote, and the token received are the real Uniswap v3 contracts.
contract ClearanceCardSepoliaSwapTest is Test {
    address internal constant ROUTER = 0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E;
    address internal constant QUOTER = 0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3;
    address internal constant WETH = 0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14;
    address internal constant USDC = 0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238;
    uint24 internal constant FEE = 3000;
    uint256 internal constant SWAP_AMOUNT = 0.01 ether;

    address internal issuer = makeAddr("issuer");
    address internal holder = makeAddr("holder");

    function test_fork_sepolia_agent_swaps_eth_for_usdc() public {
        string memory rpc = vm.envOr("SEPOLIA_RPC_URL", string("https://ethereum-sepolia-rpc.publicnode.com"));
        vm.createSelectFork(rpc);

        MockIdentityVerifier verifier = new MockIdentityVerifier(issuer);
        ClearanceCard card = new ClearanceCard(issuer, address(verifier), 0.05 ether, 1 hours);
        vm.deal(holder, 1 ether);

        vm.prank(holder);
        verifier.setOwnIdentity(IIdentityVerifier.Kind.Ens, "bolin.eth");

        address[] memory allowlist = new address[](1);
        allowlist[0] = ROUTER;
        vm.prank(holder);
        uint256 cardId = card.issueVerifiedCard{ value: 0.1 ether }(0.1 ether, 1 days, allowlist);

        (uint256 quoted,,,) = IQuoterV2(QUOTER)
            .quoteExactInputSingle(
                IQuoterV2.QuoteExactInputSingleParams({
                    tokenIn: WETH, tokenOut: USDC, amountIn: SWAP_AMOUNT, fee: FEE, sqrtPriceLimitX96: 0
                })
            );
        assertGt(quoted, 0, "0.3% WETH/USDC pool returned an empty quote");
        uint256 minOut = (quoted * 95) / 100;
        assertGt(minOut, 0);

        bytes memory data = abi.encodeCall(
            ISwapRouter02.exactInputSingle,
            (ISwapRouter02.ExactInputSingleParams({
                    tokenIn: WETH,
                    tokenOut: USDC,
                    fee: FEE,
                    recipient: holder,
                    amountIn: SWAP_AMOUNT,
                    amountOutMinimum: minOut,
                    sqrtPriceLimitX96: 0
                }))
        );

        uint256 usdcBefore = IERC20Balance(USDC).balanceOf(holder);
        bytes32 settlementId = keccak256("sepolia-agent-swap");
        vm.prank(holder);
        card.payWithCall(cardId, ROUTER, SWAP_AMOUNT, settlementId, data);

        uint256 received = IERC20Balance(USDC).balanceOf(holder) - usdcBefore;
        assertGe(received, minOut, "USDC received was below the quoted minimum");
        assertEq(card.getCard(cardId).spent, SWAP_AMOUNT);
        assertEq(card.getCard(cardId).balance, 0.09 ether);
        ClearanceCard.Settlement memory settlement = card.getSettlement(settlementId);
        assertTrue(settlement.exists);
        assertEq(settlement.to, ROUTER);
        assertEq(settlement.amount, SWAP_AMOUNT);
        assertEq(settlement.payer, holder);
    }
}
