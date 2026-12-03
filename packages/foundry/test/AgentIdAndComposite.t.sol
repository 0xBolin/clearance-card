// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { AgentIdAttester } from "../contracts/identity/AgentIdAttester.sol";
import { CompositeIdentityVerifier } from "../contracts/identity/CompositeIdentityVerifier.sol";
import { MockIdentityVerifier } from "../contracts/identity/MockIdentityVerifier.sol";
import { SpaceIdAgentVerifier } from "../contracts/identity/SpaceIdAgentVerifier.sol";
import { IIdentityVerifier } from "../contracts/interfaces/IIdentityVerifier.sol";

contract AgentIdAndCompositeTest is Test {
    AgentIdAttester internal attester;
    MockIdentityVerifier internal ensMock;
    CompositeIdentityVerifier internal composite;
    address internal issuer = makeAddr("issuer");
    address internal holder = makeAddr("holder");
    address internal stranger = makeAddr("stranger");

    function setUp() public {
        attester = new AgentIdAttester(issuer);
        ensMock = new MockIdentityVerifier(issuer);
        composite = new CompositeIdentityVerifier(address(ensMock), address(attester));
    }

    function test_attest_and_verify() public {
        vm.prank(issuer);
        attester.attest(holder, "bolin", block.timestamp + 30 days);
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = attester.verify(holder);
        assertTrue(verified);
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.AgentId));
        assertEq(label, "bolin");
    }

    function test_expired_attestation_is_unverified() public {
        vm.prank(issuer);
        attester.attest(holder, "bolin", block.timestamp + 1 hours);
        vm.warp(block.timestamp + 1 hours);
        (bool verified,,) = attester.verify(holder);
        assertFalse(verified);
    }

    function test_non_attester_cannot_attest() public {
        vm.prank(stranger);
        vm.expectRevert(AgentIdAttester.NotAttester.selector);
        attester.attest(holder, "bolin", block.timestamp + 1 days);
    }

    function test_revoke() public {
        vm.prank(issuer);
        attester.attest(holder, "bolin", block.timestamp + 30 days);
        vm.prank(issuer);
        attester.revoke(holder);
        (bool verified,,) = attester.verify(holder);
        assertFalse(verified);
    }

    function test_composite_ens_only() public {
        vm.prank(holder);
        ensMock.setOwnIdentity(IIdentityVerifier.Kind.Ens, "alice.eth");
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = composite.verify(holder);
        assertTrue(verified);
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.Ens));
        assertEq(label, "alice.eth");
    }

    function test_composite_agent_only() public {
        vm.prank(issuer);
        attester.attest(holder, "bolin", block.timestamp + 30 days);
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = composite.verify(holder);
        assertTrue(verified);
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.AgentId));
        assertEq(label, "bolin");
    }

    function test_composite_both() public {
        vm.prank(holder);
        ensMock.setOwnIdentity(IIdentityVerifier.Kind.Ens, "alice.eth");
        vm.prank(issuer);
        attester.attest(holder, "bolin", block.timestamp + 30 days);
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = composite.verify(holder);
        assertTrue(verified);
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.Both));
        assertEq(label, "alice.eth / bolin");
    }

    function test_composite_unverified_when_neither_passes() public view {
        (bool verified,,) = composite.verify(holder);
        assertFalse(verified);
    }

    function test_composite_treats_reverting_branch_as_unverified() public {
        RevertingVerifier bad = new RevertingVerifier();
        CompositeIdentityVerifier mixed = new CompositeIdentityVerifier(address(bad), address(attester));
        vm.prank(issuer);
        attester.attest(holder, "bolin", block.timestamp + 30 days);
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = mixed.verify(holder);
        assertTrue(verified);
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.AgentId));
        assertEq(label, "bolin");
    }
}

contract RevertingVerifier is IIdentityVerifier {
    function verify(address) external pure returns (bool, Kind, string memory) {
        revert("boom");
    }
}

contract SpaceIdAgentVerifierForkTest is Test {
    address internal constant SPACE_ID = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    address internal constant HOLDER = 0x8D1192EE4Bea24c86e7E53C18A9A29f52234697D;
    address internal constant EMPTY = 0x0985d0d169107DdB5F72FBfD53cAe1e28930d17F;

    function _forkBsc() internal {
        string memory rpc = vm.envOr("BSC_RPC_URL", string("https://bsc-dataseed.binance.org"));
        uint256 pinned = vm.envOr("BSC_FORK_BLOCK", uint256(137_236_240));
        try vm.createSelectFork(rpc, pinned) {
            return;
        } catch {
            vm.createSelectFork(rpc);
        }
    }

    function test_fork_known_agent_id_handle() public {
        _forkBsc();
        SpaceIdAgentVerifier verifier = new SpaceIdAgentVerifier(SPACE_ID);
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = verifier.verify(HOLDER);
        assertTrue(verified);
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.AgentId));
        assertEq(label, "bolin");
    }

    function test_fork_address_without_agent_id_is_unverified() public {
        _forkBsc();
        SpaceIdAgentVerifier verifier = new SpaceIdAgentVerifier(SPACE_ID);
        (bool verified,, string memory label) = verifier.verify(EMPTY);
        assertFalse(verified);
        assertEq(bytes(label).length, 0);
    }
}
