// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { ClearanceCard } from "../contracts/ClearanceCard.sol";
import { MockIdentityVerifier } from "../contracts/identity/MockIdentityVerifier.sol";
import { IIdentityVerifier } from "../contracts/interfaces/IIdentityVerifier.sol";

/// @notice Handler-driven invariant: ETH held by the contract always equals the sum of card balances.
contract ClearanceCardHandler is Test {
    ClearanceCard public card;
    MockIdentityVerifier public verifier;
    address[] public actors;
    address public merchant;
    uint256 public ghostSettlements;

    constructor(ClearanceCard _card, MockIdentityVerifier _verifier, address[] memory _actors, address _merchant) {
        card = _card;
        verifier = _verifier;
        actors = _actors;
        merchant = _merchant;
    }

    function presentEns(uint256 actorSeed) external {
        address actor = actors[actorSeed % actors.length];
        vm.prank(actor);
        verifier.setOwnIdentity(IIdentityVerifier.Kind.Ens, "fuzz.eth");
    }

    function clearIdentity(uint256 actorSeed) external {
        address actor = actors[actorSeed % actors.length];
        vm.prank(actor);
        verifier.setOwnIdentity(IIdentityVerifier.Kind.None, "");
    }

    function issueVerified(uint256 actorSeed, uint256 cap, uint256 duration) external {
        address actor = actors[actorSeed % actors.length];
        cap = bound(cap, 1, 2 ether);
        duration = bound(duration, 1 hours, 7 days);
        address[] memory list = new address[](1);
        list[0] = merchant;
        vm.deal(actor, actor.balance + cap);
        vm.prank(actor);
        try card.issueVerifiedCard{ value: cap }(cap, duration, list) { } catch { }
    }

    function openPrepaid(uint256 actorSeed, uint256 cap, uint256 duration) external {
        address actor = actors[actorSeed % actors.length];
        cap = bound(cap, 1, 0.05 ether);
        duration = bound(duration, 1, 1 hours);
        address[] memory list = new address[](1);
        list[0] = merchant;
        vm.deal(actor, actor.balance + cap);
        vm.prank(actor);
        try card.openPrepaidCard{ value: cap }(cap, duration, list) { } catch { }
    }

    function fund(uint256 actorSeed, uint256 cardSeed, uint256 amount) external {
        address actor = actors[actorSeed % actors.length];
        uint256[] memory ids = card.getCardIds(actor);
        if (ids.length == 0) return;
        uint256 cardId = ids[cardSeed % ids.length];
        amount = bound(amount, 1, 1 ether);
        vm.deal(actor, actor.balance + amount);
        vm.prank(actor);
        try card.fund{ value: amount }(cardId) { } catch { }
    }

    function pay(uint256 actorSeed, uint256 cardSeed, uint256 amount, bytes32 settlementSalt) external {
        address actor = actors[actorSeed % actors.length];
        uint256[] memory ids = card.getCardIds(actor);
        if (ids.length == 0) return;
        uint256 cardId = ids[cardSeed % ids.length];
        ClearanceCard.Card memory viewCard = card.getCard(cardId);
        if (viewCard.balance == 0) return;
        amount = bound(amount, 1, viewCard.balance);
        bytes32 settlementId = keccak256(abi.encode(actor, cardId, settlementSalt, ghostSettlements));
        vm.prank(actor);
        try card.pay(cardId, merchant, amount, settlementId) {
            ghostSettlements++;
        } catch { }
    }

    function withdrawExpired(uint256 actorSeed, uint256 cardSeed) external {
        address actor = actors[actorSeed % actors.length];
        uint256[] memory ids = card.getCardIds(actor);
        if (ids.length == 0) return;
        uint256 cardId = ids[cardSeed % ids.length];
        vm.warp(block.timestamp + 8 days);
        vm.prank(actor);
        try card.withdrawAfterExpiry(cardId) { } catch { }
    }
}

contract ClearanceCardInvariantTest is Test {
    ClearanceCard internal card;
    MockIdentityVerifier internal verifier;
    ClearanceCardHandler internal handler;
    address[] internal actors;

    function setUp() public {
        address issuer = makeAddr("issuer");
        verifier = new MockIdentityVerifier(issuer);
        card = new ClearanceCard(issuer, address(verifier), 0.05 ether, 1 hours);

        actors.push(makeAddr("alice"));
        actors.push(makeAddr("bob"));
        actors.push(makeAddr("cara"));
        address merchant = makeAddr("merchant");

        handler = new ClearanceCardHandler(card, verifier, actors, merchant);
        targetContract(address(handler));
    }

    function invariant_contractBalanceEqualsSumOfCardBalances() public view {
        uint256 sum;
        for (uint256 i = 0; i < actors.length; ++i) {
            uint256[] memory ids = card.getCardIds(actors[i]);
            for (uint256 j = 0; j < ids.length; ++j) {
                sum += card.getCard(ids[j]).balance;
            }
        }
        assertEq(address(card).balance, sum);
    }
}
