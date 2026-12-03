// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { ScaffoldETHDeploy } from "./DeployHelpers.s.sol";
import { EnsIdentityVerifier } from "../contracts/identity/EnsIdentityVerifier.sol";
import { AgentIdAttester } from "../contracts/identity/AgentIdAttester.sol";
import { CompositeIdentityVerifier } from "../contracts/identity/CompositeIdentityVerifier.sol";
import { ClearanceCard } from "../contracts/ClearanceCard.sol";

/// @notice Sepolia deployment: ENS Universal Resolver verifier (trustless) + Agent ID
/// attester (honest Sepolia attestation, not a BNB Chain read) + composite + card.
/// Official upgradeable Universal Resolver proxy (mainnet and Sepolia):
/// 0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe
///
/// yarn deploy --file DeploySepolia.s.sol --network sepolia --keystore <project-keystore>
contract DeploySepolia is ScaffoldETHDeploy {
    address public constant UNIVERSAL_RESOLVER = 0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe;

    function run() external ScaffoldEthDeployerRunner {
        EnsIdentityVerifier ens = new EnsIdentityVerifier(UNIVERSAL_RESOLVER);
        AgentIdAttester attester = new AgentIdAttester(deployer);
        CompositeIdentityVerifier composite = new CompositeIdentityVerifier(address(ens), address(attester));
        new ClearanceCard(deployer, address(composite), 0.05 ether, 1 hours);
    }
}
