// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { ClearanceCard } from "../contracts/ClearanceCard.sol";
import { MockIdentityVerifier } from "../contracts/identity/MockIdentityVerifier.sol";
import { IIdentityVerifier } from "../contracts/interfaces/IIdentityVerifier.sol";
import { SpaceIdAgentVerifier } from "../contracts/identity/SpaceIdAgentVerifier.sol";
import { EnsIdentityVerifier } from "../contracts/identity/EnsIdentityVerifier.sol";

contract ClearanceCardTest is Test {
    ClearanceCard internal card;
    MockIdentityVerifier internal verifier;

    address internal issuer = makeAddr("issuer");
    address internal holder = makeAddr("holder");
    address internal merchant = makeAddr("merchant");
    address internal stranger = makeAddr("stranger");

    uint256 internal constant PREPAID_MAX_CAP = 0.05 ether;
    uint256 internal constant PREPAID_MAX_DURATION = 1 hours;

    function setUp() public {
        verifier = new MockIdentityVerifier(issuer);
        card = new ClearanceCard(issuer, address(verifier), PREPAID_MAX_CAP, PREPAID_MAX_DURATION);
        vm.deal(holder, 10 ether);
        vm.deal(stranger, 10 ether);
    }

    function _allowlist() internal view returns (address[] memory list) {
        list = new address[](1);
        list[0] = merchant;
    }

    function _presentEns(address account) internal {
        vm.prank(account);
        verifier.setOwnIdentity(IIdentityVerifier.Kind.Ens, "alice.eth");
    }

    function _presentAgentId(address account) internal {
        vm.prank(account);
        verifier.setOwnIdentity(IIdentityVerifier.Kind.AgentId, "alice.ai");
    }

    function _issueVerified(uint256 cap, uint256 duration, uint256 value) internal returns (uint256 cardId) {
        _presentEns(holder);
        vm.prank(holder);
        cardId = card.issueVerifiedCard{ value: value }(cap, duration, _allowlist());
    }

    function test_unverified_cannot_issue_verified_card() public {
        (bool allowed, string memory reason) = card.checkIssueVerified(holder, 0.1 ether, 1 days, _allowlist());
        assertFalse(allowed);
        assertTrue(bytes(reason).length > 0);

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.issueVerifiedCard{ value: 0.1 ether }(0.1 ether, 1 days, _allowlist());
    }

    function test_unverified_can_open_prepaid_within_limits() public {
        vm.prank(holder);
        uint256 cardId = card.openPrepaidCard{ value: 0.05 ether }(0.05 ether, 1 hours, _allowlist());
        ClearanceCard.Card memory issued = card.getCard(cardId);
        assertEq(issued.holder, holder);
        assertEq(issued.cap, 0.05 ether);
        assertEq(issued.balance, 0.05 ether);
        assertEq(uint256(issued.lane), uint256(ClearanceCard.Lane.Prepaid));
        assertTrue(card.isAllowed(cardId, merchant));
    }

    function test_prepaid_rejects_cap_above_max() public {
        uint256 cap = PREPAID_MAX_CAP + 1;
        (bool allowed, string memory reason) = card.checkOpenPrepaid(holder, cap, 1 hours, _allowlist(), cap);
        assertFalse(allowed);

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.openPrepaidCard{ value: cap }(cap, 1 hours, _allowlist());
    }

    function test_prepaid_accepts_exact_max_cap() public {
        vm.prank(holder);
        uint256 cardId = card.openPrepaidCard{ value: PREPAID_MAX_CAP }(PREPAID_MAX_CAP, 1 hours, _allowlist());
        assertEq(card.getCard(cardId).cap, PREPAID_MAX_CAP);
    }

    function test_prepaid_rejects_duration_above_max() public {
        uint256 duration = PREPAID_MAX_DURATION + 1;
        (bool allowed, string memory reason) =
            card.checkOpenPrepaid(holder, 0.01 ether, duration, _allowlist(), 0.01 ether);
        assertFalse(allowed);

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.openPrepaidCard{ value: 0.01 ether }(0.01 ether, duration, _allowlist());
    }

    function test_prepaid_rejects_partial_fund() public {
        (bool allowed, string memory reason) =
            card.checkOpenPrepaid(holder, 0.05 ether, 1 hours, _allowlist(), 0.04 ether);
        assertFalse(allowed);

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.openPrepaidCard{ value: 0.04 ether }(0.05 ether, 1 hours, _allowlist());
    }

    function test_prepaid_rejects_multi_allowlist() public {
        address[] memory list = new address[](2);
        list[0] = merchant;
        list[1] = stranger;
        (bool allowed,) = card.checkOpenPrepaid(holder, 0.05 ether, 1 hours, list, 0.05 ether);
        assertFalse(allowed);
    }

    function test_verified_ens_can_issue_card() public {
        uint256 cardId = _issueVerified(0.2 ether, 2 days, 0.2 ether);
        ClearanceCard.Card memory issued = card.getCard(cardId);
        assertEq(issued.holder, holder);
        assertEq(issued.cap, 0.2 ether);
        assertEq(issued.identityLabel, "alice.eth");
        assertEq(uint256(issued.lane), uint256(ClearanceCard.Lane.Verified));
        assertEq(uint256(issued.identityKind), uint256(IIdentityVerifier.Kind.Ens));
    }

    function test_verified_agent_id_can_issue_card() public {
        _presentAgentId(holder);
        vm.prank(holder);
        uint256 cardId = card.issueVerifiedCard{ value: 0.1 ether }(0.1 ether, 1 days, _allowlist());
        assertEq(card.getCard(cardId).identityLabel, "alice.ai");
        assertEq(uint256(card.getCard(cardId).identityKind), uint256(IIdentityVerifier.Kind.AgentId));
    }

    function test_verified_holder_cannot_use_prepaid_path() public {
        _presentEns(holder);
        (bool allowed,) = card.checkOpenPrepaid(holder, 0.05 ether, 1 hours, _allowlist(), 0.05 ether);
        assertFalse(allowed);
    }

    function test_pay_success_registers_settlement() public {
        uint256 cardId = _issueVerified(0.2 ether, 1 days, 0.2 ether);
        bytes32 settlementId = keccak256("settle-1");
        uint256 merchantBefore = merchant.balance;

        vm.prank(holder);
        card.pay(cardId, merchant, 0.05 ether, settlementId);

        ClearanceCard.Settlement memory settlement = card.getSettlement(settlementId);
        assertTrue(settlement.exists);
        assertEq(settlement.cardId, cardId);
        assertEq(settlement.amount, 0.05 ether);
        assertEq(settlement.to, merchant);
        assertEq(card.getCard(cardId).spent, 0.05 ether);
        assertEq(card.getCard(cardId).balance, 0.15 ether);
        assertEq(merchant.balance, merchantBefore + 0.05 ether);
    }

    function test_pay_over_cap_reverts() public {
        uint256 cardId = _issueVerified(0.1 ether, 1 days, 0.1 ether);
        bytes32 settlementId = keccak256("over-cap");
        (bool allowed, string memory reason) = card.checkPay(cardId, holder, merchant, 0.11 ether, settlementId);
        assertFalse(allowed);

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.pay(cardId, merchant, 0.11 ether, settlementId);
    }

    function test_pay_exact_cap_succeeds() public {
        uint256 cardId = _issueVerified(0.1 ether, 1 days, 0.1 ether);
        vm.prank(holder);
        card.pay(cardId, merchant, 0.1 ether, keccak256("exact-cap"));
        assertEq(card.getCard(cardId).spent, 0.1 ether);
    }

    function test_pay_unlisted_reverts() public {
        uint256 cardId = _issueVerified(0.1 ether, 1 days, 0.1 ether);
        bytes32 settlementId = keccak256("unlisted");
        (bool allowed, string memory reason) = card.checkPay(cardId, holder, stranger, 0.01 ether, settlementId);
        assertFalse(allowed);

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.pay(cardId, stranger, 0.01 ether, settlementId);
    }

    function test_pay_expired_reverts() public {
        uint256 cardId = _issueVerified(0.1 ether, 1 hours, 0.1 ether);
        vm.warp(block.timestamp + 1 hours);
        (bool allowed,) = card.checkPay(cardId, holder, merchant, 0.01 ether, keccak256("expired"));
        assertFalse(allowed);
    }

    function test_pay_duplicate_settlement_reverts() public {
        uint256 cardId = _issueVerified(0.2 ether, 1 days, 0.2 ether);
        bytes32 settlementId = keccak256("dup");
        vm.prank(holder);
        card.pay(cardId, merchant, 0.01 ether, settlementId);

        (bool allowed, string memory reason) = card.checkPay(cardId, holder, merchant, 0.01 ether, settlementId);
        assertFalse(allowed);

        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(ClearanceCard.PolicyRejected.selector, reason));
        card.pay(cardId, merchant, 0.01 ether, settlementId);
    }

    function test_pay_zero_settlement_id_reverts() public {
        uint256 cardId = _issueVerified(0.1 ether, 1 days, 0.1 ether);
        (bool allowed,) = card.checkPay(cardId, holder, merchant, 0.01 ether, bytes32(0));
        assertFalse(allowed);
    }

    function test_pay_not_holder_reverts() public {
        uint256 cardId = _issueVerified(0.1 ether, 1 days, 0.1 ether);
        vm.prank(stranger);
        vm.expectRevert();
        card.pay(cardId, merchant, 0.01 ether, keccak256("stolen"));
    }

    function test_withdraw_after_expiry_returns_leftover() public {
        uint256 cardId = _issueVerified(0.2 ether, 1 hours, 0.2 ether);
        vm.prank(holder);
        card.pay(cardId, merchant, 0.05 ether, keccak256("before-expiry"));
        vm.warp(block.timestamp + 1 hours);

        uint256 before = holder.balance;
        vm.prank(holder);
        card.withdrawAfterExpiry(cardId);
        assertEq(holder.balance, before + 0.15 ether);
        assertEq(card.getCard(cardId).balance, 0);
    }

    function test_withdraw_before_expiry_reverts() public {
        uint256 cardId = _issueVerified(0.2 ether, 1 hours, 0.2 ether);
        vm.prank(holder);
        vm.expectRevert();
        card.withdrawAfterExpiry(cardId);
    }

    function test_issuer_cannot_drain() public {
        uint256 cardId = _issueVerified(0.2 ether, 1 hours, 0.2 ether);
        vm.prank(issuer);
        vm.expectRevert();
        card.withdrawAfterExpiry(cardId);
    }

    function test_default_identity_is_unverified() public view {
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = verifier.verify(holder);
        assertFalse(verified);
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.None));
        assertEq(bytes(label).length, 0);
    }

    function test_ens_placeholder_is_fail_closed() public {
        EnsIdentityVerifier ens = new EnsIdentityVerifier(address(0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e));
        (bool verified,,) = ens.verify(holder);
        assertFalse(verified);
    }

    function test_space_id_verifier_fail_closed_when_balance_zero() public {
        SpaceIdAgentStub stub = new SpaceIdAgentStub();
        SpaceIdAgentVerifier spaceVerifier = new SpaceIdAgentVerifier(address(stub));
        (bool verified,,) = spaceVerifier.verify(holder);
        assertFalse(verified);
    }

    function testFuzz_prepaid_cap_boundary(uint256 cap) public {
        cap = bound(cap, 1, PREPAID_MAX_CAP * 2);
        bool expectOk = cap <= PREPAID_MAX_CAP;
        (bool allowed,) = card.checkOpenPrepaid(holder, cap, PREPAID_MAX_DURATION, _allowlist(), cap);
        assertEq(allowed, expectOk);

        if (expectOk) {
            vm.deal(holder, cap);
            vm.prank(holder);
            uint256 cardId = card.openPrepaidCard{ value: cap }(cap, PREPAID_MAX_DURATION, _allowlist());
            assertEq(card.getCard(cardId).cap, cap);
        } else {
            vm.deal(holder, cap);
            vm.prank(holder);
            vm.expectRevert();
            card.openPrepaidCard{ value: cap }(cap, PREPAID_MAX_DURATION, _allowlist());
        }
    }

    function testFuzz_pay_within_and_beyond_cap(uint256 cap, uint256 amount) public {
        cap = bound(cap, 1, 5 ether);
        amount = bound(amount, 1, 6 ether);
        uint256 cardId = _issueVerified(cap, 1 days, cap);
        bytes32 settlementId = keccak256(abi.encode(cap, amount));
        bool expectOk = amount <= cap;
        (bool allowed,) = card.checkPay(cardId, holder, merchant, amount, settlementId);
        assertEq(allowed, expectOk);
        if (expectOk) {
            vm.prank(holder);
            card.pay(cardId, merchant, amount, settlementId);
            assertEq(card.getCard(cardId).spent, amount);
            assertTrue(card.getSettlement(settlementId).exists);
        } else {
            vm.prank(holder);
            vm.expectRevert();
            card.pay(cardId, merchant, amount, settlementId);
            assertFalse(card.getSettlement(settlementId).exists);
        }
    }
}

contract SpaceIdAgentStub {
    function balanceOf(address) external pure returns (uint256) {
        return 0;
    }

    function handleOf(address) external pure returns (string memory) {
        return "";
    }
}
