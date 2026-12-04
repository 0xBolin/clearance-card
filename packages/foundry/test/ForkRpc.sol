// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Test } from "forge-std/Test.sol";

/// @notice Fork a pinned block when the RPC still serves its state, otherwise fork latest.
/// publicnode returns the block header for an older pin and then rejects the state read
/// (HTTP 403 archive token, or a missing trie node). That rejection is not catchable once
/// `createSelectFork` has selected the block, so the state is probed with `vm.rpc` first.
abstract contract ForkRpc is Test {
    function _selectForkOrLatest(string memory rpc, uint256 pinned, address probe) internal {
        if (_pinnedStateAvailable(rpc, pinned, probe)) {
            vm.createSelectFork(rpc, pinned);
            return;
        }
        vm.createSelectFork(rpc);
    }

    function _pinnedStateAvailable(string memory rpc, uint256 pinned, address probe) internal returns (bool) {
        string memory params = string.concat('["', vm.toString(probe), '","', _hexQuantity(pinned), '"]');
        try vm.rpc(rpc, "eth_getCode", params) returns (bytes memory) {
            return true;
        } catch {
            return false;
        }
    }

    function _hexQuantity(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0x0";
        bytes16 alphabet = "0123456789abcdef";
        uint256 temp = value;
        uint256 length;
        while (temp != 0) {
            length++;
            temp >>= 4;
        }
        bytes memory buffer = new bytes(length);
        while (value != 0) {
            length--;
            buffer[length] = alphabet[value & 0xf];
            value >>= 4;
        }
        return string.concat("0x", string(buffer));
    }
}
