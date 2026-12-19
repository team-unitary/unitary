// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title BonusLedger
/// @notice Non-transferable bonus credits (API-key bonus, promos, referrals).
///         Bonus can only be spent on compute through JobEscrow. Amounts use 18 decimals like CC.
contract BonusLedger is AccessControl {
    bytes32 public constant GRANTER_ROLE = keccak256("GRANTER_ROLE");
    bytes32 public constant ESCROW_ROLE = keccak256("ESCROW_ROLE");

    mapping(address => uint256) public available;
    mapping(address => uint256) public locked;

    /// @notice Max bonus a granter may hand out per UTC day (limits damage from a leaked hot key).
    uint256 public dailyGrantCap;
    mapping(uint256 => uint256) public grantedOnDay;

    event BonusGranted(address indexed user, uint256 amount, bytes32 indexed reason, bytes32 ref);
    event BonusLocked(address indexed user, uint256 amount);
    event BonusUnlocked(address indexed user, uint256 amount);
    event BonusConsumed(address indexed user, uint256 amount);
    event DailyGrantCapSet(uint256 cap);

    error DailyCapExceeded();
    error Insufficient();

    constructor(address admin, uint256 _dailyGrantCap) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        dailyGrantCap = _dailyGrantCap;
    }

    function setDailyGrantCap(uint256 cap) external onlyRole(DEFAULT_ADMIN_ROLE) {
        dailyGrantCap = cap;
        emit DailyGrantCapSet(cap);
    }

    function grant(address user, uint256 amount, bytes32 reason, bytes32 ref) external onlyRole(GRANTER_ROLE) {
        uint256 day = block.timestamp / 1 days;
        uint256 total = grantedOnDay[day] + amount;
        if (total > dailyGrantCap) revert DailyCapExceeded();
        grantedOnDay[day] = total;
        available[user] += amount;
        emit BonusGranted(user, amount, reason, ref);
    }

    function lock(address user, uint256 amount) external onlyRole(ESCROW_ROLE) {
        if (available[user] < amount) revert Insufficient();
        available[user] -= amount;
        locked[user] += amount;
        emit BonusLocked(user, amount);
    }

    function unlock(address user, uint256 amount) external onlyRole(ESCROW_ROLE) {
        if (locked[user] < amount) revert Insufficient();
        locked[user] -= amount;
        available[user] += amount;
        emit BonusUnlocked(user, amount);
    }

    function consumeLocked(address user, uint256 amount) external onlyRole(ESCROW_ROLE) {
        if (locked[user] < amount) revert Insufficient();
        locked[user] -= amount;
        emit BonusConsumed(user, amount);
    }
}
