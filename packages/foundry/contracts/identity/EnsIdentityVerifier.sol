// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { IIdentityVerifier } from "../interfaces/IIdentityVerifier.sol";

interface IUniversalResolver {
    function reverse(bytes calldata lookupAddress, uint256 coinType)
        external
        view
        returns (string memory primary, address resolver, address reverseResolver);

    function resolve(bytes calldata name, bytes calldata data)
        external
        view
        returns (bytes memory result, address resolver);
}

interface IAddrResolver {
    function addr(bytes32 node) external view returns (address);
}

/// @title EnsIdentityVerifier
/// @notice Onchain ENS primary-name check through the official upgradeable Universal
/// Resolver proxy `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` (same address on
/// mainnet and Sepolia). That is the entrypoint the official ENS App and docs
/// target for the current (ENSv2) deployment; the v1 registry
/// `0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e` is Sepolia (Legacy) and is not
/// what a name registered in the official app is guaranteed to pass.
///
/// A qualifying name must have a reverse record and must independently
/// forward-resolve back to the same address. Missing records, empty results,
/// reverts (including OffchainLookup / CCIP-Read), and forward mismatches are
/// unverified (fail closed). This contract cannot complete CCIP-Read HTTP, so
/// names that only resolve through an offchain gateway will not pass.
///
/// Not deployed on the local Anvil demo, which keeps MockIdentityVerifier on the card.
contract EnsIdentityVerifier is IIdentityVerifier {
    /// @dev SLIP-44 coin type for ETH. Universal Resolver `reverse` already
    /// checks that the returned primary name forward-resolves to the lookup
    /// address; `verify` still repeats that forward check itself.
    uint256 private constant COIN_TYPE_ETH = 60;

    address public immutable universalResolver;

    error InvalidUniversalResolver();

    constructor(address _universalResolver) {
        if (_universalResolver == address(0)) revert InvalidUniversalResolver();
        universalResolver = _universalResolver;
    }

    function verify(address account) external view override returns (bool verified, Kind kind, string memory label) {
        if (account == address(0) || universalResolver.code.length == 0) {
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
        (bool ok, bytes memory data) = universalResolver.staticcall(
            abi.encodeWithSelector(IUniversalResolver.reverse.selector, abi.encodePacked(account), COIN_TYPE_ETH)
        );
        if (!ok) {
            return "";
        }
        try this.decodeReverse(data) returns (string memory primary, address, address) {
            return primary;
        } catch {
            return "";
        }
    }

    function _forwardResolvesTo(string memory ensName, address account) internal view returns (bool) {
        bytes memory dnsName = _dnsEncode(ensName);
        bytes32 node = _namehash(ensName);
        if (dnsName.length == 0 || node == bytes32(0)) {
            return false;
        }
        (bool ok, bytes memory data) = universalResolver.staticcall(
            abi.encodeWithSelector(
                IUniversalResolver.resolve.selector, dnsName, abi.encodeWithSelector(IAddrResolver.addr.selector, node)
            )
        );
        if (!ok) {
            return false;
        }
        try this.decodeResolve(data) returns (bytes memory result, address) {
            try this.decodeAddress(result) returns (address resolved) {
                return resolved == account && resolved != address(0);
            } catch {
                return false;
            }
        } catch {
            return false;
        }
    }

    /// @dev External so `verify` can try/catch a malformed ABI decode and fail closed.
    function decodeReverse(bytes memory data)
        external
        pure
        returns (string memory primary, address resolver, address reverseResolver)
    {
        return abi.decode(data, (string, address, address));
    }

    /// @dev External so `verify` can try/catch a malformed ABI decode and fail closed.
    function decodeResolve(bytes memory data) external pure returns (bytes memory result, address resolver) {
        return abi.decode(data, (bytes, address));
    }

    /// @dev External so `verify` can try/catch a malformed ABI decode and fail closed.
    function decodeAddress(bytes memory data) external pure returns (address) {
        return abi.decode(data, (address));
    }

    /// @dev DNS wire-format encoding of a dotted ENS name, with a trailing 0x00.
    /// Rejects empty labels, labels longer than 63 bytes, and uppercase letters
    /// (ENS names from the Universal Resolver are already normalized).
    function _dnsEncode(string memory name) internal pure returns (bytes memory) {
        bytes memory raw = bytes(name);
        uint256 length = raw.length;
        if (length == 0 || raw[0] == "." || raw[length - 1] == ".") {
            return "";
        }

        bytes memory out = new bytes(length + 2);
        uint256 outIndex;
        uint256 labelStart;
        for (uint256 i; i <= length; ++i) {
            if (i == length || raw[i] == ".") {
                uint256 labelLen = i - labelStart;
                if (labelLen == 0 || labelLen > 63) {
                    return "";
                }
                out[outIndex] = bytes1(uint8(labelLen));
                unchecked {
                    ++outIndex;
                }
                for (uint256 j; j < labelLen; ++j) {
                    bytes1 char = raw[labelStart + j];
                    uint8 code = uint8(char);
                    if (code >= 0x41 && code <= 0x5A) {
                        return "";
                    }
                    out[outIndex] = char;
                    unchecked {
                        ++outIndex;
                    }
                }
                labelStart = i + 1;
            }
        }
        return out;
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
