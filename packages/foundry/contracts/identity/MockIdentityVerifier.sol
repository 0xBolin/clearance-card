// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { IIdentityVerifier } from "../interfaces/IIdentityVerifier.sol";

/// @title MockIdentityVerifier
/// @notice Local-demo verifier. An account starts unverified (fail closed) and can present a
/// mock ENS name and/or `.ai` Agent ID so the five-step UI can be exercised without a
/// cross-chain read. Replace this address on ClearanceCard with EnsIdentityVerifier or
/// SpaceIdAgentVerifier when those backends are wired.
contract MockIdentityVerifier is IIdentityVerifier {
    address public immutable admin;

    mapping(address => Kind) private _kind;
    mapping(address => string) private _label;

    event IdentitySet(address indexed account, Kind kind, string label);

    error NotAdmin();
    error InvalidLabel();

    constructor(address _admin) {
        admin = _admin;
    }

    /// @notice Demo switch: the caller sets their own mock identity. Kind.None clears it.
    function setOwnIdentity(Kind kind, string calldata label) external {
        _set(msg.sender, kind, label);
    }

    /// @notice Test/setup helper so fixtures can assign an identity to any account.
    function setIdentity(address account, Kind kind, string calldata label) external {
        if (msg.sender != admin) revert NotAdmin();
        _set(account, kind, label);
    }

    function verify(address account) external view override returns (bool verified, Kind kind, string memory label) {
        kind = _kind[account];
        label = _label[account];
        verified = kind != Kind.None && bytes(label).length != 0;
        if (!verified) {
            return (false, Kind.None, "");
        }
    }

    function _set(address account, Kind kind, string calldata label) internal {
        if (kind == Kind.None) {
            delete _kind[account];
            delete _label[account];
            emit IdentitySet(account, Kind.None, "");
            return;
        }
        if (bytes(label).length == 0) revert InvalidLabel();
        _kind[account] = kind;
        _label[account] = label;
        emit IdentitySet(account, kind, label);
    }
}
