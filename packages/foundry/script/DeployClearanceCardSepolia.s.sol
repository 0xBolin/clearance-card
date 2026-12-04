// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { ScaffoldETHDeploy } from "./DeployHelpers.s.sol";
import { ClearanceCard } from "../contracts/ClearanceCard.sol";

/// @notice Deploy a new ClearanceCard on Sepolia without redeploying the identity verifiers.
/// The previous card (pay() only, no calldata path) stays at
/// 0x6B1a21F7593743F236d541b646B86D667B6F2311.
///
/// Reused Sepolia verifiers, already broadcast from the project deployer:
/// - EnsIdentityVerifier          0x344FfAd2f4864cB770b656fa97543158e99D7Fe5
/// - AgentIdAttester              0xc34E56A8DDeb68FE1CFb7D4A421fcFCa27c609f2
/// - CompositeIdentityVerifier    0x06f6Aaa2dbFa00F621B1Ea693d9E8Ccd558290C6
///
/// This script does not broadcast by itself. Run it from a machine that holds the keystore:
/// yarn deploy --file DeployClearanceCardSepolia.s.sol --network sepolia --keystore clearance-card-sepolia
///
/// After it confirms, record the new ClearanceCard address in
/// packages/nextjs/contracts/deployedContracts.ts. Keep the address above as the prior deployment.
contract DeployClearanceCardSepolia is ScaffoldETHDeploy {
    address public constant COMPOSITE_VERIFIER = 0x06f6Aaa2dbFa00F621B1Ea693d9E8Ccd558290C6;

    function run() external ScaffoldEthDeployerRunner {
        new ClearanceCard(deployer, COMPOSITE_VERIFIER, 0.05 ether, 1 hours);
    }
}
