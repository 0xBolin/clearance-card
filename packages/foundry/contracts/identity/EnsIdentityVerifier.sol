// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { IIdentityVerifier } from "../interfaces/IIdentityVerifier.sol";

interface IENSRegistry {
    function resolver(bytes32 node) external view returns (address);
}

interface INameResolver {
    function name(bytes32 node) external view returns (string memory);
}

interface IAddrResolver {
    function addr(bytes32 node) external view returns (address);
}

/// @title EnsIdentityVerifier
/// @notice Onchain ENS primary-name check against the official registry
/// `0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e` (same address on mainnet and Sepolia).
/// A qualifying name must have a reverse record and must forward-resolve back to the
/// same address. Any missing resolver, empty name, revert, or forward mismatch is
/// unverified (fail closed). This contract does not use CCIP-Read; names that only
/// resolve through an offchain gateway will not pass.
///
/// Not deployed on the local Anvil demo, which keeps MockIdentityVerifier on the card.
contract EnsIdentityVerifier is IIdentityVerifier {
    /// @dev namehash("addr.reverse")
    bytes32 private constant ADDR_REVERSE_NODE = 0x91d1777781884d03a6757a803996e38de2a42967fb37eeaca72729271025a9e2;

    IENSRegistry public immutable registry;

    error InvalidRegistry();

    constructor(address _registry) {
        if (_registry == address(0)) revert InvalidRegistry();
        registry = IENSRegistry(_registry);
    }

    function verify(address account) external view override returns (bool verified, Kind kind, string memory label) {
        if (account == address(0)) {
            return (false, Kind.None, "");
        }

        string memory ensName = _reverseName(account);
        if (bytes(ensName).length == 0) {
            return (false, Kind.None, "");
        }
        if (!_forwardResolvesTo(ensName, account)) {
            return (false, Kind.None, "");
        }
        return (true, Kind.Ens, ensName);
    }

    function _reverseName(address account) internal view returns (string memory) {
        bytes32 node = keccak256(abi.encodePacked(ADDR_REVERSE_NODE, _sha3HexAddress(account)));
        address resolverAddr = _resolverOf(node);
        if (resolverAddr == address(0) || resolverAddr.code.length == 0) {
            return "";
        }
        (bool ok, bytes memory data) =
            resolverAddr.staticcall(abi.encodeWithSelector(INameResolver.name.selector, node));
        if (!ok) {
            return "";
        }
        return _decodeString(data);
    }

    function _forwardResolvesTo(string memory ensName, address account) internal view returns (bool) {
        bytes32 node = _namehash(ensName);
        if (node == bytes32(0)) {
            return false;
        }
        address resolverAddr = _resolverOf(node);
        if (resolverAddr == address(0)) {
            return false;
        }
        if (resolverAddr.code.length == 0) {
            return false;
        }
        (bool ok, bytes memory data) =
            resolverAddr.staticcall(abi.encodeWithSelector(IAddrResolver.addr.selector, node));
        if (!ok) {
            return false;
        }
        address resolved = _decodeAddress(data);
        return resolved == account && resolved != address(0);
    }

    function _resolverOf(bytes32 node) internal view returns (address) {
        (bool ok, bytes memory data) =
            address(registry).staticcall(abi.encodeWithSelector(IENSRegistry.resolver.selector, node));
        if (!ok) {
            return address(0);
        }
        return _decodeAddress(data);
    }

    function _decodeAddress(bytes memory data) internal pure returns (address) {
        if (data.length < 32) {
            return address(0);
        }
        return abi.decode(data, (address));
    }

    function _decodeString(bytes memory data) internal pure returns (string memory) {
        if (data.length < 64) {
            return "";
        }
        return abi.decode(data, (string));
    }

    /// @dev Official ENS ReverseRegistrar algorithm: keccak256 of the 40-char lowercase hex address.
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
        bytes memory raw = bytes(name);
        uint256 length = raw.length;
        if (length == 0 || raw[0] == "." || raw[length - 1] == ".") {
            return bytes32(0);
        }

        bytes32 node;
        uint256 labelEnd = length;
        for (uint256 i = length; i > 0; --i) {
            uint8 char = uint8(raw[i - 1]);
            if (char == uint8(bytes1("."))) {
                if (i == labelEnd) {
                    return bytes32(0);
                }
                node = keccak256(abi.encodePacked(node, keccak256(_slice(raw, i, labelEnd - i))));
                labelEnd = i - 1;
            }
        }
        if (labelEnd == 0) {
            return bytes32(0);
        }
        return keccak256(abi.encodePacked(node, keccak256(_slice(raw, 0, labelEnd))));
    }

    function _slice(bytes memory data, uint256 start, uint256 length) internal pure returns (bytes memory out) {
        out = new bytes(length);
        for (uint256 i = 0; i < length; ++i) {
            out[i] = data[start + i];
        }
    }
}
