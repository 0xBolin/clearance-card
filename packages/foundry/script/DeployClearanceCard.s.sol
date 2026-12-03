// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { ScaffoldETHDeploy } from "./DeployHelpers.s.sol";
import { MockIdentityVerifier } from "../contracts/identity/MockIdentityVerifier.sol";
import { ClearanceCard } from "../contracts/ClearanceCard.sol";

/// @notice Deploys the local-demo verifier and the clearance card.
/// Prepaid defaults: 0.05 ETH cap, 1 hour duration — measured at deploy time as constructor args, not memorized gas.
contract DeployClearanceCard is ScaffoldETHDeploy {
    function run() external ScaffoldEthDeployerRunner {
        MockIdentityVerifier verifier = new MockIdentityVerifier(deployer);
        new ClearanceCard(deployer, address(verifier), 0.05 ether, 1 hours);
    }
}
