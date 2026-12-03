// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { IIdentityVerifier } from "../interfaces/IIdentityVerifier.sol";

/// @title AgentIdAttester
/// @notice Sepolia-side record that an address holds a SPACE ID Agent ID handle.
/// This is an attestation, not a bridge and not a trustless read of BNB Chain.
/// The live handle is read in the app with an `eth_call` to
/// `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` on BNB Chain. The card contract
/// cannot make that call from Sepolia, so issuance only sees this attestation
/// when the attester (typically the card issuer) has written a still-valid record.
contract AgentIdAttester is IIdentityVerifier {
    struct Record {
        string handle;
        uint256 expiresAt;
    }

    address public attester;
    mapping(address => Record) private _records;

    event Attested(address indexed account, string handle, uint256 expiresAt);
    event Revoked(address indexed account);
    event AttesterUpdated(address indexed attester);

    error InvalidAddress();
    error InvalidHandle();
    error AlreadyExpired();
    error NotAttester();

    modifier onlyAttester() {
        if (msg.sender != attester) revert NotAttester();
        _;
    }

    constructor(address _attester) {
        if (_attester == address(0)) revert InvalidAddress();
        attester = _attester;
    }

    function setAttester(address nextAttester) external onlyAttester {
        if (nextAttester == address(0)) revert InvalidAddress();
        attester = nextAttester;
        emit AttesterUpdated(nextAttester);
    }

    function attest(address account, string calldata handle, uint256 expiresAt) external onlyAttester {
        if (account == address(0)) revert InvalidAddress();
        if (bytes(handle).length == 0) revert InvalidHandle();
        if (expiresAt <= block.timestamp) revert AlreadyExpired();
        _records[account] = Record({ handle: handle, expiresAt: expiresAt });
        emit Attested(account, handle, expiresAt);
    }

    function revoke(address account) external onlyAttester {
        delete _records[account];
        emit Revoked(account);
    }

    function recordOf(address account) external view returns (Record memory) {
        return _records[account];
    }

    function verify(address account) external view override returns (bool verified, Kind kind, string memory label) {
        Record memory rec = _records[account];
        if (bytes(rec.handle).length == 0 || rec.expiresAt <= block.timestamp) {
            return (false, Kind.None, "");
        }
        return (true, Kind.AgentId, rec.handle);
    }
}
