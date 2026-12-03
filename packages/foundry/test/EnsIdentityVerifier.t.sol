// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";
import { EnsIdentityVerifier } from "../contracts/identity/EnsIdentityVerifier.sol";
import { IIdentityVerifier } from "../contracts/interfaces/IIdentityVerifier.sol";

contract MockUniversalResolver {
    mapping(address => string) public primaryOf;
    mapping(string => address) public addrOf;
    bool public reverseReverts;
    bool public resolveReverts;

    function setPrimary(address account, string calldata ensName) external {
        primaryOf[account] = ensName;
    }

    function setAddr(string calldata ensName, address account) external {
        addrOf[ensName] = account;
    }

    function setReverseReverts(bool value) external {
        reverseReverts = value;
    }

    function setResolveReverts(bool value) external {
        resolveReverts = value;
    }

    function reverse(
        bytes calldata lookupAddress,
        uint256 /* coinType */
    )
        external
        view
        returns (string memory primary, address resolver, address reverseResolver)
    {
        if (reverseReverts) revert("reverse failed");
        require(lookupAddress.length == 20, "lookup must be 20 bytes");
        address account = address(bytes20(lookupAddress));
        return (primaryOf[account], address(this), address(this));
    }

    function resolve(
        bytes calldata name,
        bytes calldata /* data */
    )
        external
        view
        returns (bytes memory result, address resolver)
    {
        if (resolveReverts) revert("resolve failed");
        return (abi.encode(addrOf[_dnsDecode(name)]), address(this));
    }

    function _dnsDecode(bytes calldata packet) internal pure returns (string memory) {
        require(packet.length >= 2 && packet[packet.length - 1] == 0x00, "bad dns");
        bytes memory out = new bytes(packet.length);
        uint256 i;
        uint256 o;
        bool first = true;
        while (i < packet.length) {
            uint256 labelLen = uint8(packet[i]);
            if (labelLen == 0) {
                break;
            }
            unchecked {
                ++i;
            }
            if (!first) {
                out[o] = ".";
                unchecked {
                    ++o;
                }
            }
            first = false;
            for (uint256 j; j < labelLen; ++j) {
                out[o] = packet[i];
                unchecked {
                    ++o;
                    ++i;
                }
            }
        }
        bytes memory trimmed = new bytes(o);
        for (uint256 k; k < o; ++k) {
            trimmed[k] = out[k];
        }
        return string(trimmed);
    }
}

contract EnsIdentityVerifierTest is Test {
    EnsIdentityVerifier internal verifier;
    MockUniversalResolver internal resolver;
    address internal alice = makeAddr("alice");
    address internal spoof = makeAddr("spoof");

    function setUp() public {
        resolver = new MockUniversalResolver();
        verifier = new EnsIdentityVerifier(address(resolver));
    }

    function _setQualifyingName(address account, string memory ensName) internal {
        resolver.setPrimary(account, ensName);
        resolver.setAddr(ensName, account);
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
        resolver.setAddr("alice.eth", alice);
        (bool verified,,) = verifier.verify(alice);
        assertFalse(verified);
    }

    function test_spoofed_reverse_without_matching_forward_is_unverified() public {
        resolver.setPrimary(spoof, "alice.eth");
        resolver.setAddr("alice.eth", alice);
        (bool verified,,) = verifier.verify(spoof);
        assertFalse(verified);
    }

    function test_forward_to_zero_is_unverified() public {
        resolver.setPrimary(alice, "alice.eth");
        (bool verified,,) = verifier.verify(alice);
        assertFalse(verified);
    }

    function test_resolver_revert_is_fail_closed() public {
        _setQualifyingName(alice, "alice.eth");
        resolver.setReverseReverts(true);
        (bool verified,,) = verifier.verify(alice);
        assertFalse(verified);
    }

    function test_forward_resolver_revert_is_fail_closed() public {
        _setQualifyingName(alice, "alice.eth");
        resolver.setResolveReverts(true);
        (bool verified,,) = verifier.verify(alice);
        assertFalse(verified);
    }

    function test_zero_address_is_unverified() public view {
        (bool verified,,) = verifier.verify(address(0));
        assertFalse(verified);
    }

    function test_constructor_rejects_zero_resolver() public {
        vm.expectRevert(EnsIdentityVerifier.InvalidUniversalResolver.selector);
        new EnsIdentityVerifier(address(0));
    }

    function test_malformed_name_is_unverified() public {
        resolver.setPrimary(alice, ".eth");
        resolver.setAddr(".eth", alice);
        (bool verified,,) = verifier.verify(alice);
        assertFalse(verified);
    }

    function test_no_code_resolver_is_fail_closed() public {
        EnsIdentityVerifier empty = new EnsIdentityVerifier(address(0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe));
        (bool verified,,) = empty.verify(alice);
        assertFalse(verified);
    }
}

contract EnsIdentityVerifierForkTest is Test {
    address internal constant UNIVERSAL_RESOLVER = 0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe;
    address internal constant VITALIK = 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045;
    address internal constant EMPTY = 0x8D1192EE4Bea24c86e7E53C18A9A29f52234697D;
    // Sepolia primary name picartotest.eth, confirmed via the official Universal Resolver.
    address internal constant SEPOLIA_PICARTO = 0x89cC687E01FD43864b07b951c469Ea40a0b5CC7e;

    function _forkMainnet() internal {
        string memory rpc = vm.envOr("MAINNET_RPC_URL", string("https://ethereum-rpc.publicnode.com"));
        uint256 pinned = vm.envOr("MAINNET_FORK_BLOCK", uint256(26_551_377));
        try vm.createSelectFork(rpc, pinned) {
            return;
        } catch {
            vm.createSelectFork(rpc);
        }
    }

    function _forkSepolia() internal {
        string memory rpc = vm.envOr("SEPOLIA_RPC_URL", string("https://ethereum-sepolia-rpc.publicnode.com"));
        uint256 pinned = vm.envOr("SEPOLIA_FORK_BLOCK", uint256(12_264_702));
        try vm.createSelectFork(rpc, pinned) {
            return;
        } catch {
            vm.createSelectFork(rpc);
        }
    }

    function test_fork_vitalik_primary_name() public {
        _forkMainnet();
        EnsIdentityVerifier verifier = new EnsIdentityVerifier(UNIVERSAL_RESOLVER);
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = verifier.verify(VITALIK);
        assertTrue(verified, "vitalik.eth must resolve on the pinned or latest mainnet fork");
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.Ens));
        assertEq(label, "vitalik.eth");
    }

    function test_fork_address_without_primary_name_is_unverified() public {
        _forkMainnet();
        EnsIdentityVerifier verifier = new EnsIdentityVerifier(UNIVERSAL_RESOLVER);
        (bool verified,, string memory label) = verifier.verify(EMPTY);
        assertFalse(verified);
        assertEq(bytes(label).length, 0);
    }

    function test_fork_sepolia_ensv2_primary_name() public {
        _forkSepolia();
        EnsIdentityVerifier verifier = new EnsIdentityVerifier(UNIVERSAL_RESOLVER);
        (bool verified, IIdentityVerifier.Kind kind, string memory label) = verifier.verify(SEPOLIA_PICARTO);
        assertTrue(verified, "picartotest.eth must resolve through the Sepolia Universal Resolver");
        assertEq(uint256(kind), uint256(IIdentityVerifier.Kind.Ens));
        assertEq(label, "picartotest.eth");
    }

    function test_fork_sepolia_address_without_primary_name_is_unverified() public {
        _forkSepolia();
        EnsIdentityVerifier verifier = new EnsIdentityVerifier(UNIVERSAL_RESOLVER);
        (bool verified,, string memory label) = verifier.verify(EMPTY);
        assertFalse(verified);
        assertEq(bytes(label).length, 0);
    }
}
