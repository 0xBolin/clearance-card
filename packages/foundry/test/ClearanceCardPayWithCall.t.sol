// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { ClearanceCard } from "../contracts/ClearanceCard.sol";
import { MockIdentityVerifier } from "../contracts/identity/MockIdentityVerifier.sol";
import { IIdentityVerifier } from "../contracts/interfaces/IIdentityVerifier.sol";

/// @notice Accepts the forwarded ETH and calldata. Stands in for an allowlisted router.
contract RecordingRouter {
    uint256 public hits;
    uint256 public lastValue;
    address public lastSender;
    bytes public lastData;

    function exactInputSingle(uint256 minOut) external payable returns (uint256) {
        hits += 1;
        lastValue = msg.value;
        lastSender = msg.sender;
        lastData = msg.data;
        return minOut;
    }
}

contract RevertingRouter {
    error Slippage();

    function exactInputSingle(uint256) external payable returns (uint256) {
        revert Slippage();
    }
}

contract ClearanceCardPayWithCallTest is Test {
    ClearanceCard internal card;
    MockIdentityVerifier internal verifier;
    RecordingRouter internal router;

    address internal issuer = makeAddr("issuer");
    address internal holder = makeAddr("holder");
    address internal merchant = makeAddr("merchant");

    uint256 internal constant PREPAID_MAX_CAP = 0.05 ether;
    uint256 internal constant PREPAID_MAX_DURATION = 1 hours;

    function setUp() public {
        verifier = new MockIdentityVerifier(issuer);
        card = new ClearanceCard(issuer, address(verifier), PREPAID_MAX_CAP, PREPAID_MAX_DURATION);
        router = new RecordingRouter();
        vm.deal(holder, 10 ether);
    }

    function _verifiedAllowlist() internal view returns (address[] memory list) {
        list = new address[](2);
        list[0] = merchant;
        list[1] = address(router);
    }

    function _merchantOnly() internal view returns (address[] memory list) {
        list = new address[](1);
        list[0] = merchant;
    }

    function _swapData() internal pure returns (bytes memory) {
        return abi.encodeWithSelector(RecordingRouter.exactInputSingle.selector, uint256(1));
    }

    function _issueVerified() internal returns (uint256 cardId) {
        vm.prank(holder);
        verifier.setOwnIdentity(IIdentityVerifier.Kind.Ens, "bolin.eth");
        vm.prank(holder);
        cardId = card.issueVerifiedCard{ value: 0.1 ether }(0.1 ether, 1 days, _verifiedAllowlist());
    }

    function test_payWithCall_success_registers_settlement_and_forwards_calldata() public {
        uint256 cardId = _issueVerified();
        bytes32 settlementId = keccak256("swap-1");
        uint256 routerBefore = address(router).balance;

        vm.prank(holder);
        card.payWithCall(cardId, address(router), 0.01 ether, settlementId, _swapData());

        ClearanceCard.Settlement memory settlement = card.getSettlement(settlementId);
        assertTrue(settlement.exists);
        assertEq(settlement.cardId, cardId);
        assertEq(settlement.payer, holder);
        assertEq(settlement.to, address(router));
        assertEq(settlement.amount, 0.01 ether);
        assertEq(card.getCard(cardId).spent, 0.01 ether);
        assertEq(card.getCard(cardId).balance, 0.09 ether);
        assertEq(address(router).balance, routerBefore + 0.01 ether);
        assertEq(router.hits(), 1);
        assertEq(router.lastValue(), 0.01 ether);
        assertEq(router.lastSender(), address(card));
        assertEq(router.lastData(), _swapData());
    }

    function test_pay_still_works_after_payWithCall_is_added() public {
        uint256 cardId = _issueVerified();
        uint256 merchantBefore = merchant.balance;
        vm.prank(holder);
        card.pay(cardId, merchant, 0.02 ether, keccak256("merchant-pay"));
        assertEq(merchant.balance, merchantBefore + 0.02 ether);
        assertEq(card.getCard(cardId).spent, 0.02 ether);
    }

    function test_prepaid_cannot_name_router_and_merchant() public {
        address[] memory list = _verifiedAllowlist();
        (bool allowed, string memory reason) = card.checkOpenPrepaid(holder, 0.05 ether, 1 hours, list, 0.05 ether);
        assertFalse(allowed);
        assertEq(reason, "Unverified prepaid cards may name only a single allowlisted payee");
    }

    function test_prepaid_cannot_call_router() public {
        vm.prank(holder);
        uint256 cardId = card.openPrepaidCard{ value: 0.05 ether }(0.05 ether, 1 hours, _merchantOnly());
        bytes32 settlementId = keccak256("prepaid-router");
        bytes memory data = _swapData();

        (bool allowed, string memory reason) =
            card.checkPayWithCall(cardId, holder, address(router), 0.01 ether, settlementId, data);
        assertFalse(allowed);
        assertEq(reason, "Payee is not on this card's allowlist");

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.payWithCall(cardId, address(router), 0.01 ether, settlementId, data);
        assertEq(router.hits(), 0);
        assertFalse(card.getSettlement(settlementId).exists);
    }

    function test_verified_card_without_router_on_allowlist_refuses_swap() public {
        vm.prank(holder);
        verifier.setOwnIdentity(IIdentityVerifier.Kind.Ens, "bolin.eth");
        vm.prank(holder);
        uint256 cardId = card.issueVerifiedCard{ value: 0.1 ether }(0.1 ether, 1 days, _merchantOnly());
        bytes32 settlementId = keccak256("not-listed");
        bytes memory data = _swapData();

        (bool allowed, string memory reason) =
            card.checkPayWithCall(cardId, holder, address(router), 0.01 ether, settlementId, data);
        assertFalse(allowed);
        assertEq(reason, "Payee is not on this card's allowlist");

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.payWithCall(cardId, address(router), 0.01 ether, settlementId, data);
    }

    function test_payWithCall_over_cap_reverts() public {
        uint256 cardId = _issueVerified();
        bytes32 settlementId = keccak256("over-cap-swap");
        bytes memory data = _swapData();
        (bool allowed, string memory reason) =
            card.checkPayWithCall(cardId, holder, address(router), 0.11 ether, settlementId, data);
        assertFalse(allowed);
        assertEq(reason, "Payment would exceed the card's spending cap");

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.payWithCall(cardId, address(router), 0.11 ether, settlementId, data);
        assertEq(card.getCard(cardId).balance, 0.1 ether);
    }

    function test_payWithCall_replay_reverts() public {
        uint256 cardId = _issueVerified();
        bytes32 settlementId = keccak256("replay-swap");
        vm.prank(holder);
        card.payWithCall(cardId, address(router), 0.01 ether, settlementId, _swapData());

        (bool allowed, string memory reason) =
            card.checkPayWithCall(cardId, holder, address(router), 0.01 ether, settlementId, _swapData());
        assertFalse(allowed);
        assertEq(reason, "This settlement id was already used; refusing a duplicate debit");

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.payWithCall(cardId, address(router), 0.01 ether, settlementId, _swapData());
        assertEq(router.hits(), 1);
        assertEq(card.getCard(cardId).spent, 0.01 ether);
    }

    function test_payWithCall_empty_calldata_reverts() public {
        uint256 cardId = _issueVerified();
        bytes32 settlementId = keccak256("empty");
        (bool allowed, string memory reason) =
            card.checkPayWithCall(cardId, holder, address(router), 0.01 ether, settlementId, "");
        assertFalse(allowed);
        assertEq(reason, "Calldata is required for a routed payment");

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.payWithCall(cardId, address(router), 0.01 ether, settlementId, "");
    }

    function test_payWithCall_router_revert_does_not_debit() public {
        RevertingRouter rejecting = new RevertingRouter();
        vm.prank(holder);
        verifier.setOwnIdentity(IIdentityVerifier.Kind.Ens, "bolin.eth");
        address[] memory list = new address[](1);
        list[0] = address(rejecting);
        vm.prank(holder);
        uint256 cardId = card.issueVerifiedCard{ value: 0.1 ether }(0.1 ether, 1 days, list);
        bytes32 settlementId = keccak256("slip");
        bytes memory data = abi.encodeWithSelector(RevertingRouter.exactInputSingle.selector, uint256(1));

        vm.prank(holder);
        vm.expectRevert(RevertingRouter.Slippage.selector);
        card.payWithCall(cardId, address(rejecting), 0.01 ether, settlementId, data);

        assertEq(card.getCard(cardId).balance, 0.1 ether);
        assertEq(card.getCard(cardId).spent, 0);
        assertFalse(card.getSettlement(settlementId).exists);
        assertEq(address(card).balance, 0.1 ether);
    }
}
