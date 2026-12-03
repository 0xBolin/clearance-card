// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { EnsIdentityVerifier } from "../contracts/identity/EnsIdentityVerifier.sol";
import { IIdentityVerifier } from "../contracts/interfaces/IIdentityVerifier.sol";

contract MockENSRegistry {
    mapping(bytes32 => address) public resolvers;

    function setResolver(bytes32 node, address resolver) external {
        resolvers[node] = resolver;
    }

    function resolver(bytes32 node) external view returns (address) {
        return resolvers[node];
    }
}

contract MockENSResolver {
    mapping(bytes32 => string) public names;
    mapping(bytes32 => address) public addrs;
    bool public nameReverts;
    bool public addrReverts;

    function setName(bytes32 node, string calldata ensName) external {
        names[node] = ensName;
    }

    function setAddr(bytes32 node, address account) external {
        addrs[node] = account;
    }

    function setNameReverts(bool value) external {
        nameReverts = value;
    }

    function setAddrReverts(bool value) external {
        addrReverts = value;
    }

    function name(bytes32 node) external view returns (string memory) {
        if (nameReverts) revert("name failed");
        return names[node];
    }

    function addr(bytes32 node) external view returns (address) {
        if (addrReverts) revert("addr failed");
        return addrs[node];
    }
}

contract EnsIdentityVerifierTest is Test {
    EnsIdentityVerifier internal verifier;
    MockENSRegistry internal registry;
    MockENSResolver internal resolver;
    address internal alice = makeAddr("alice");
    address internal spoof = makeAddr("spoof");

    bytes32 internal constant ADDR_REVERSE_NODE = 0x91d1777781884d03a6757a803996e38de2a42967fb37eeaca72729271025a9e2;

    function setUp() public {
        registry = new MockENSRegistry();
        resolver = new MockENSResolver();
        verifier = new EnsIdentityVerifier(address(registry));
    }

    function _reverseNode(address account) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(ADDR_REVERSE_NODE, _sha3HexAddress(account)));
    }

    function _sha3HexAddress(address addr) internal pure returns (bytes32 ret) {
        // Same digest as ENS ReverseRegistrar, written at the free-memory pointer so
        // we do not clobber Solidity's scratch space or free-memory pointer at 0x40.
        assembly {
            let lookup := 0x3031323334353637383961626364656600000000000000000000000000000000
            let ptr := mload(0x40)
            for { let i := 40 } gt(i, 0) { } {
                i := sub(i, 1)
                mstore8(add(ptr, i), byte(and(addr, 0xf), lookup))
                addr := div(addr, 0x10)
                i := sub(i, 1)
                mstore8(add(ptr, i), byte(and(addr, 0xf), lookup))
                addr := div(addr, 0x10)
            }
            ret := keccak256(ptr, 40)
        }
    }

    function _namehash(string memory name) internal pure returns (bytes32) {
        // alice.eth = keccak256(keccak256(0, keccak256("eth")), keccak256("alice"))
        bytes memory raw = bytes(name);
        bytes32 node;
        uint256 labelEnd = raw.length;
        for (uint256 i = raw.length; i > 0; --i) {
            if (raw[i - 1] == ".") {
                node = keccak256(abi.encodePacked(node, keccak256(_slice(raw, i, labelEnd - i))));
                labelEnd = i - 1;
            }
        }
        return keccak256(abi.encodePacked(node, keccak256(_slice(raw, 0, labelEnd))));
    }

    function _slice(bytes memory data, uint256 start, uint256 length) internal pure returns (bytes memory out) {
        out = new bytes(length);
        for (uint256 i = 0; i < length; ++i) {
            out[i] = data[start + i];
        }
    }

    function _setQualifyingName(address account, string memory ensName) internal {
        bytes32 reverseNode = _reverseNode(account);
        bytes32 forwardNode = _namehash(ensName);
        registry.setResolver(reverseNode, address(resolver));
        registry.setResolver(forwardNode, address(resolver));
        resolver.setName(reverseNode, ensName);
        resolver.setAddr(forwardNode, account);
    }

    function test_qualifying_reverse_and_forward_passes() public {
        _setQualifyingName(alice, "alice.eth");
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = verifier.verify(alice);
        assertTrue(verified);
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.Ens));
        assertEq(label, "alice.eth");
    }

    function test_nested_name_passes() public {
        _setQualifyingName(alice, "wallet.alice.eth");
        (bool verified,, string memory label) = verifier.verify(alice);
        assertTrue(verified);
        assertEq(label, "wallet.alice.eth");
    }

    function test_no_reverse_record_is_unverified() public view {
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = verifier.verify(alice);
        assertFalse(verified);
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.None));
        assertEq(bytes(label).length, 0);
    }

    function test_empty_reverse_name_is_unverified() public {
        bytes32 reverseNode = _reverseNode(alice);
        registry.setResolver(reverseNode, address(resolver));
        (bool verified,,) = verifier.verify(alice);
        assertFalse(verified);
    }

    function test_spoofed_reverse_without_matching_forward_is_unverified() public {
        bytes32 reverseNode = _reverseNode(spoof);
        bytes32 forwardNode = _namehash("alice.eth");
        registry.setResolver(reverseNode, address(resolver));
        registry.setResolver(forwardNode, address(resolver));
        resolver.setName(reverseNode, "alice.eth");
        resolver.setAddr(forwardNode, alice);
        (bool verified,,) = verifier.verify(spoof);
        assertFalse(verified);
    }

    function test_forward_to_zero_is_unverified() public {
        bytes32 reverseNode = _reverseNode(alice);
        bytes32 forwardNode = _namehash("alice.eth");
        registry.setResolver(reverseNode, address(resolver));
        registry.setResolver(forwardNode, address(resolver));
        resolver.setName(reverseNode, "alice.eth");
        (bool verified,,) = verifier.verify(alice);
        assertFalse(verified);
    }

    function test_resolver_revert_is_fail_closed() public {
        _setQualifyingName(alice, "alice.eth");
        resolver.setNameReverts(true);
        (bool verified,,) = verifier.verify(alice);
        assertFalse(verified);
    }

    function test_forward_resolver_revert_is_fail_closed() public {
        _setQualifyingName(alice, "alice.eth");
        resolver.setAddrReverts(true);
        (bool verified,,) = verifier.verify(alice);
        assertFalse(verified);
    }

    function test_zero_address_is_unverified() public view {
        (bool verified,,) = verifier.verify(address(0));
        assertFalse(verified);
    }

    function test_constructor_rejects_zero_registry() public {
        vm.expectRevert(EnsIdentityVerifier.InvalidRegistry.selector);
        new EnsIdentityVerifier(address(0));
    }

    function test_malformed_name_is_unverified() public {
        bytes32 reverseNode = _reverseNode(alice);
        registry.setResolver(reverseNode, address(resolver));
        resolver.setName(reverseNode, ".eth");
        (bool verified,,) = verifier.verify(alice);
        assertFalse(verified);
    }
}

contract EnsIdentityVerifierForkTest is Test {
    address internal constant ENS_REGISTRY = 0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e;
    address internal constant VITALIK = 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045;
    address internal constant EMPTY = 0x8D1192EE4Bea24c86e7E53C18A9A29f52234697D;

    function _forkMainnet() internal {
        string memory rpc = vm.envOr("MAINNET_RPC_URL", string("https://ethereum-rpc.publicnode.com"));
        uint256 pinned = vm.envOr("MAINNET_FORK_BLOCK", uint256(26_551_377));
        try vm.createSelectFork(rpc, pinned) {
            return;
        } catch {
            vm.createSelectFork(rpc);
        }
    }

    function test_fork_vitalik_primary_name() public {
        _forkMainnet();
        EnsIdentityVerifier verifier = new EnsIdentityVerifier(ENS_REGISTRY);
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = verifier.verify(VITALIK);
        assertTrue(verified, "vitalik.eth must resolve on the pinned or latest mainnet fork");
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.Ens));
        assertEq(label, "vitalik.eth");
    }

    function test_fork_address_without_primary_name_is_unverified() public {
        _forkMainnet();
        EnsIdentityVerifier verifier = new EnsIdentityVerifier(ENS_REGISTRY);
        (bool verified,, string memory label) = verifier.verify(EMPTY);
        assertFalse(verified);
        assertEq(bytes(label).length, 0);
    }
}
