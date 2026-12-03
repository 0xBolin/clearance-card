// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { IIdentityVerifier } from "../interfaces/IIdentityVerifier.sol";

/// @dev SPACE ID soulbound Agent ID NFT on BNB Chain.
/// Confirm with `cast code` / official docs before any mainnet or funded use.
interface ISpaceIdAgentNft {
    function balanceOf(address owner) external view returns (uint256);
    function handleOf(address owner) external view returns (string memory);
}

/// @title SpaceIdAgentVerifier
/// @notice Slot for `.ai` Agent ID checks against SPACE ID's soulbound NFT
/// `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` on BNB Chain. This call only works
/// on that chain (or a fork of it). Not deployed for the local Anvil demo — first-night
/// issuance uses MockIdentityVerifier so the five-step flow is not blocked on a
/// cross-chain read.
contract SpaceIdAgentVerifier is IIdentityVerifier {
    ISpaceIdAgentNft public immutable agentNft;

    error InvalidAgentNft();

    constructor(address _agentNft) {
        if (_agentNft == address(0)) revert InvalidAgentNft();
        agentNft = ISpaceIdAgentNft(_agentNft);
    }

    function verify(address account) external view override returns (bool verified, Kind kind, string memory label) {
        uint256 balance = agentNft.balanceOf(account);
        if (balance == 0) {
            return (false, Kind.None, "");
        }
        label = agentNft.handleOf(account);
        if (bytes(label).length == 0) {
            return (false, Kind.None, "");
        }
        return (true, Kind.AgentId, label);
    }
}
