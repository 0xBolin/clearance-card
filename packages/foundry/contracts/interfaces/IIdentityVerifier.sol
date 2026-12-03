// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title IIdentityVerifier
/// @notice Pluggable identity check used at card issuance. Implementations must fail closed:
/// an unrecognized or unreadable identity is treated as unverified, not as a pass.
interface IIdentityVerifier {
    enum Kind {
        None,
        Ens,
        AgentId,
        Both
    }

    /// @notice Check whether `account` presents a recognized identity.
    /// @return verified True only when a concrete ENS name and/or Agent ID was confirmed.
    /// @return kind The identity kind that passed, or Kind.None.
    /// @return label Human-readable ENS name or `.ai` Agent ID handle. Empty when unverified.
    function verify(address account) external view returns (bool verified, Kind kind, string memory label);
}
