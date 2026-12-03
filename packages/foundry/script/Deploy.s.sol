// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "./DeployHelpers.s.sol";
import { DeployClearanceCard } from "./DeployClearanceCard.s.sol";

/**
 * @notice Main deployment script for all contracts
 * @dev yarn deploy  # runs this script (without `--file` flag)
 */
contract DeployScript is ScaffoldETHDeploy {
    function run() external {
        DeployClearanceCard deployClearanceCard = new DeployClearanceCard();
        deployClearanceCard.run();
    }
}
