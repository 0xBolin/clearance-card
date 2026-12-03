// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { ScaffoldETHDeploy } from "./DeployHelpers.s.sol";
import { EnsIdentityVerifier } from "../contracts/identity/EnsIdentityVerifier.sol";
import { AgentIdAttester } from "../contracts/identity/AgentIdAttester.sol";
import { CompositeIdentityVerifier } from "../contracts/identity/CompositeIdentityVerifier.sol";
import { ClearanceCard } from "../contracts/ClearanceCard.sol";

/// @notice Sepolia deployment: ENS registry verifier (trustless) + Agent ID attester
/// (honest Sepolia attestation, not a BNB Chain read) + composite + card.
/// Official ENS registry on Sepolia: 0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e
///
/// yarn deploy --file DeploySepolia.s.sol --network sepolia --keystore <project-keystore>
contract DeploySepolia is ScaffoldETHDeploy {
    address public constant ENS_REGISTRY = 0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e;

    function run() external ScaffoldEthDeployerRunner {
        EnsIdentityVerifier ens = new EnsIdentityVerifier(ENS_REGISTRY);
        AgentIdAttester attester = new AgentIdAttester(deployer);
        CompositeIdentityVerifier composite = new CompositeIdentityVerifier(address(ens), address(attester));
        new ClearanceCard(deployer, address(composite), 0.05 ether, 1 hours);
    }
}
