// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ComputeCredit} from "./ComputeCredit.sol";
import {BonusLedger} from "./BonusLedger.sol";
import {PricingConfig} from "./PricingConfig.sol";
import {SupplierRegistry} from "./SupplierRegistry.sol";
import {PayoutVault} from "./PayoutVault.sol";

/// @title JobEscrow
/// @notice Locks credits for a GPU / agent job, settles usage per minute (bonus first, then CC),
///         burns what was used, refunds the rest and emits a public receipt.
///         Users can always get their remaining funds back: requestClose + forceClose work even
///         when the contract is paused or the settler is offline.
contract JobEscrow is AccessControl, Pausable, ReentrancyGuard {
    bytes32 public constant SETTLER_ROLE = keccak256("SETTLER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    enum Status {
        None,
        Open,
        Closed,
        Cancelled
    }

    struct Job {
        address user;
        Status status;
        uint64 openedAt;
        uint64 closeRequestedAt;
        bytes32 listingId;
        bytes32 specRef; // off-chain job spec (image, template, region) registered with the backend
        uint256 nodeId; // 0 = provider GPU
        address supplier;
        uint256 ratePerMinute; // CC (18 dec), frozen at open
        uint64 maxMinutes;
        uint64 settledMinutes;
        uint256 lockedBonus;
        uint256 lockedCC;
        uint256 ccBurned;
        uint256 bonusUsed;
    }

    ComputeCredit public immutable credit;
    BonusLedger public immutable bonus;
    PricingConfig public immutable pricing;
    SupplierRegistry public immutable registry;
    PayoutVault public immutable payouts;

    uint256 public jobCount;
    mapping(uint256 => Job) internal _jobs;

    /// @notice How long the settler has to close a job after the user asks, before forceClose opens up.
    uint64 public closeTimeout = 30 minutes;
    /// @notice Upper bound on minutes locked in one go (24h * 30).
    uint64 public maxMinutesPerLock = 43_200;

    event JobOpened(
        uint256 indexed jobId,
        address indexed user,
        bytes32 indexed listingId,
        bytes32 specRef,
        uint256 nodeId,
        uint256 ratePerMinute,
        uint64 maxMinutes,
        uint256 bonusLocked,
        uint256 ccLocked
    );
    event JobToppedUp(uint256 indexed jobId, uint64 mins, uint64 maxMinutes, uint256 bonusLocked, uint256 ccLocked);
    event JobSettled(uint256 indexed jobId, uint64 minutesTotal, uint256 cost, uint256 bonusUsed, uint256 ccBurned);
    event CloseRequested(uint256 indexed jobId, address indexed user);
    event JobReceipt(
        uint256 indexed jobId,
        address indexed user,
        bytes32 indexed listingId,
        uint256 nodeId,
        uint64 billedMinutes,
        uint256 ccBurned,
        uint256 bonusUsed,
        uint256 ccRefunded,
        uint256 bonusRefunded,
        bool forced
    );
    event JobCancelled(uint256 indexed jobId, uint256 ccRefunded, uint256 bonusRefunded);
    event CloseTimeoutSet(uint64 timeout);

    error ListingInactive();
    error NodeInactive();
    error BadMinutes();
    error NotOpen();
    error NotJobOwner();
    error TooEarly();
    error AlreadySettled();
    error TimeoutTooLong();

    constructor(
        address admin,
        ComputeCredit _credit,
        BonusLedger _bonus,
        PricingConfig _pricing,
        SupplierRegistry _registry,
        PayoutVault _payouts
    ) {
        credit = _credit;
        bonus = _bonus;
        pricing = _pricing;
        registry = _registry;
        payouts = _payouts;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
    }

    // ---------------------------------------------------------------- admin

    /// @notice The wait before a user may force-close. Bounded so an admin can never switch the exit off.
    uint64 public constant MAX_CLOSE_TIMEOUT = 7 days;

    function setCloseTimeout(uint64 t) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (t > MAX_CLOSE_TIMEOUT) revert TimeoutTooLong();
        closeTimeout = t;
        emit CloseTimeoutSet(t);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // ---------------------------------------------------------------- user

    /// @notice Lock credits for `maxMinutes` of the listing. Bonus credits are used first.
    ///         Caller must have approved this contract for the CC part.
    function openJob(bytes32 listingId, uint64 maxMinutes, bytes32 specRef)
        external
        whenNotPaused
        nonReentrant
        returns (uint256 jobId)
    {
        if (maxMinutes == 0 || maxMinutes > maxMinutesPerLock) revert BadMinutes();
        PricingConfig.Listing memory l = pricing.getListing(listingId);
        if (!l.active) revert ListingInactive();

        address supplier;
        if (l.nodeId != 0) {
            if (!registry.isActive(l.nodeId)) revert NodeInactive();
            supplier = registry.ownerOf(l.nodeId);
        }

        jobId = ++jobCount;
        Job storage j = _jobs[jobId];
        j.user = msg.sender;
        j.status = Status.Open;
        j.openedAt = uint64(block.timestamp);
        j.listingId = listingId;
        j.specRef = specRef;
        j.nodeId = l.nodeId;
        j.supplier = supplier;
        j.ratePerMinute = l.ccPerMinute;

        (uint256 b, uint256 c) = _lock(j, maxMinutes);
        emit JobOpened(jobId, msg.sender, listingId, specRef, l.nodeId, l.ccPerMinute, maxMinutes, b, c);
    }

    /// @notice Extend a running job. The owner can call it, and so can the settler (auto-renew),
    ///         which pulls from the owner's existing CC allowance.
    function topUp(uint256 jobId, uint64 mins) external whenNotPaused nonReentrant {
        Job storage j = _jobs[jobId];
        if (j.status != Status.Open) revert NotOpen();
        if (msg.sender != j.user && !hasRole(SETTLER_ROLE, msg.sender)) revert NotJobOwner();
        if (j.closeRequestedAt != 0) revert NotOpen();
        if (mins == 0 || mins > maxMinutesPerLock) revert BadMinutes();
        (uint256 b, uint256 c) = _lock(j, mins);
        emit JobToppedUp(jobId, mins, j.maxMinutes, b, c);
    }

    function requestClose(uint256 jobId) external {
        Job storage j = _jobs[jobId];
        if (j.user != msg.sender) revert NotJobOwner();
        if (j.status != Status.Open) revert NotOpen();
        if (j.closeRequestedAt == 0) j.closeRequestedAt = uint64(block.timestamp);
        emit CloseRequested(jobId, msg.sender);
    }

    /// @notice Safety valve: if the settler has not closed the job within `closeTimeout` of the
    ///         user's request, the user closes it at the last settled minute and takes the rest back.
    function forceClose(uint256 jobId) external nonReentrant {
        Job storage j = _jobs[jobId];
        if (j.user != msg.sender) revert NotJobOwner();
        if (j.status != Status.Open) revert NotOpen();
        if (j.closeRequestedAt == 0 || block.timestamp < j.closeRequestedAt + closeTimeout) revert TooEarly();
        _finish(jobId, j, true);
    }

    // ---------------------------------------------------------------- settler

    /// @param minutesTotal total billable minutes so far (monotonic, capped at maxMinutes)
    function settle(uint256 jobId, uint64 minutesTotal) external onlyRole(SETTLER_ROLE) nonReentrant {
        Job storage j = _jobs[jobId];
        if (j.status != Status.Open) revert NotOpen();
        _settle(jobId, j, minutesTotal);
    }

    function closeJob(uint256 jobId, uint64 finalMinutes) external onlyRole(SETTLER_ROLE) nonReentrant {
        Job storage j = _jobs[jobId];
        if (j.status != Status.Open) revert NotOpen();
        _settle(jobId, j, finalMinutes);
        _finish(jobId, j, false);
    }

    /// @notice Provisioning failed or no capacity: refund everything, nothing is charged.
    function cancelJob(uint256 jobId) external onlyRole(SETTLER_ROLE) nonReentrant {
        Job storage j = _jobs[jobId];
        if (j.status != Status.Open) revert NotOpen();
        if (j.settledMinutes != 0) revert AlreadySettled();
        (uint256 c, uint256 b) = _refund(j);
        j.status = Status.Cancelled;
        emit JobCancelled(jobId, c, b);
    }

    // ---------------------------------------------------------------- views

    function getJob(uint256 jobId) external view returns (Job memory) {
        return _jobs[jobId];
    }

    // ---------------------------------------------------------------- internal

    function _lock(Job storage j, uint64 mins) internal returns (uint256 fromBonus, uint256 fromCC) {
        uint256 cost = j.ratePerMinute * mins;
        uint256 avail = bonus.available(j.user);
        fromBonus = avail < cost ? avail : cost;
        fromCC = cost - fromBonus;
        if (fromBonus > 0) bonus.lock(j.user, fromBonus);
        if (fromCC > 0) credit.transferFrom(j.user, address(this), fromCC);
        j.lockedBonus += fromBonus;
        j.lockedCC += fromCC;
        j.maxMinutes += mins;
    }

    function _settle(uint256 jobId, Job storage j, uint64 minutesTotal) internal {
        if (minutesTotal < j.settledMinutes || minutesTotal > j.maxMinutes) revert BadMinutes();
        uint64 delta = minutesTotal - j.settledMinutes;
        if (delta == 0) return;
        uint256 cost = j.ratePerMinute * delta;

        uint256 b = j.lockedBonus < cost ? j.lockedBonus : cost;
        uint256 c = cost - b;
        j.lockedBonus -= b;
        j.lockedCC -= c;
        j.settledMinutes = minutesTotal;
        j.bonusUsed += b;
        j.ccBurned += c;

        if (b > 0) bonus.consumeLocked(j.user, b);
        if (c > 0) credit.burn(c);
        if (j.nodeId != 0) {
            payouts.accrue(j.supplier, j.nodeId, bytes32(jobId), (cost * pricing.supplierShareBps()) / 10_000);
        }
        emit JobSettled(jobId, minutesTotal, cost, b, c);
    }

    function _finish(uint256 jobId, Job storage j, bool forced) internal {
        (uint256 c, uint256 b) = _refund(j);
        j.status = Status.Closed;
        emit JobReceipt(jobId, j.user, j.listingId, j.nodeId, j.settledMinutes, j.ccBurned, j.bonusUsed, c, b, forced);
    }

    function _refund(Job storage j) internal returns (uint256 c, uint256 b) {
        c = j.lockedCC;
        b = j.lockedBonus;
        j.lockedCC = 0;
        j.lockedBonus = 0;
        if (b > 0) bonus.unlock(j.user, b);
        if (c > 0) credit.transfer(j.user, c);
    }
}
