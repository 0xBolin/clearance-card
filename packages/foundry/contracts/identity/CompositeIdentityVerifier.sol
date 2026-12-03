// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { IIdentityVerifier } from "../interfaces/IIdentityVerifier.sol";

/// @title CompositeIdentityVerifier
/// @notice ORs two verifiers for issuance. A revert or empty result on one branch is
/// treated as unverified for that branch only (fail closed per source, not a pass).
/// Typical Sepolia wiring: ENS (trustless onchain registry) plus Agent ID attester
/// (trusted Sepolia record, not a BNB Chain read).
contract CompositeIdentityVerifier is IIdentityVerifier {
    IIdentityVerifier public immutable ensVerifier;
    IIdentityVerifier public immutable agentVerifier;

    error InvalidVerifier();

    constructor(address _ensVerifier, address _agentVerifier) {
        if (_ensVerifier == address(0) || _agentVerifier == address(0)) revert InvalidVerifier();
        ensVerifier = IIdentityVerifier(_ensVerifier);
        agentVerifier = IIdentityVerifier(_agentVerifier);
    }

    function verify(address account) external view override returns (bool verified, Kind kind, string memory label) {
        (bool ensOk,, string memory ensLabel) = _safeVerify(ensVerifier, account);
        (bool agentOk,, string memory agentLabel) = _safeVerify(agentVerifier, account);

        if (ensOk && agentOk) {
            return (true, Kind.Both, _join(ensLabel, agentLabel));
        }
        if (ensOk) {
            return (true, Kind.Ens, ensLabel);
        }
        if (agentOk) {
            return (true, Kind.AgentId, agentLabel);
        }
        return (false, Kind.None, "");
    }

    function _safeVerify(IIdentityVerifier verifier, address account)
        internal
        view
        returns (bool ok, Kind kind, string memory label)
    {
        try verifier.verify(account) returns (bool verified, Kind verifiedKind, string memory verifiedLabel) {
            if (!verified || verifiedKind == Kind.None || bytes(verifiedLabel).length == 0) {
                return (false, Kind.None, "");
            }
            return (verified, verifiedKind, verifiedLabel);
        } catch {
            return (false, Kind.None, "");
        }
    }

    function _join(string memory ensLabel, string memory agentLabel) internal pure returns (string memory) {
        return string.concat(ensLabel, " / ", agentLabel);
    }
}
