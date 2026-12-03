// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { IIdentityVerifier } from "../interfaces/IIdentityVerifier.sol";

/// @title EnsIdentityVerifier
/// @notice Slot for a later Sepolia/mainnet ENS verifier. The ENS registry on those
/// networks is `0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e`. This contract is fail-closed
/// until reverse-record lookup is wired and tested; it is not deployed for the local Anvil demo.
contract EnsIdentityVerifier is IIdentityVerifier {
    address public immutable registry;

    error InvalidRegistry();

    constructor(address _registry) {
        if (_registry == address(0)) revert InvalidRegistry();
        registry = _registry;
    }

    /// @dev Intentionally returns unverified. Do not swap this into ClearanceCard until
    /// reverse resolution against `registry` is implemented and covered by fork tests.
    function verify(address) external view override returns (bool, Kind, string memory) {
        if (registry == address(0)) {
            return (false, Kind.None, "");
        }
        return (false, Kind.None, "");
    }
}
