// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ComputeCredit} from "./ComputeCredit.sol";
import {PricingConfig} from "./PricingConfig.sol";

/// @title PayoutVault
/// @notice Supplier earnings. JobEscrow accrues CC-denominated earnings per supplier.
///         Suppliers claim either as CC (instant, + bonus) or as USDG after the hold period.
///         USDG claims are paid from this contract's USDG balance, funded by the treasury.
contract PayoutVault is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant ESCROW_ROLE = keccak256("ESCROW_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    struct Accrual {
        uint128 amount; // CC, 18 decimals
        uint64 at;
    }

    IERC20 public immutable usdg;
    ComputeCredit public immutable credit;
    PricingConfig public immutable pricing;

    mapping(address => Accrual[]) internal _accruals;
    mapping(address => uint256) public head; // index of first unclaimed accrual
    mapping(address => uint256) public unclaimed; // total unclaimed CC

    event EarningsAccrued(address indexed supplier, uint256 indexed nodeId, bytes32 indexed jobId, uint256 amount);
    event ClaimedCC(address indexed supplier, uint256 earned, uint256 minted);
    event ClaimedUSDG(address indexed supplier, uint256 earned, uint256 usdgPaid);

    error NothingToClaim();
    error AmountTooLarge();

    constructor(address admin, IERC20 _usdg, ComputeCredit _credit, PricingConfig _pricing) {
        usdg = _usdg;
        credit = _credit;
        pricing = _pricing;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    function accrue(address supplier, uint256 nodeId, bytes32 jobId, uint256 amount) external onlyRole(ESCROW_ROLE) {
        if (amount == 0) return;
        if (amount > type(uint128).max) revert AmountTooLarge();
        _accruals[supplier].push(Accrual(uint128(amount), uint64(block.timestamp)));
        unclaimed[supplier] += amount;
        emit EarningsAccrued(supplier, nodeId, jobId, amount);
    }

    /// @notice Amount claimable as USDG right now (accruals older than the hold period), in CC.
    function maturedOf(address supplier) public view returns (uint256 total) {
        Accrual[] storage a = _accruals[supplier];
        uint256 cutoff = block.timestamp - pricing.usdgHoldPeriod();
        for (uint256 i = head[supplier]; i < a.length && a[i].at <= cutoff; i++) {
            total += a[i].amount;
        }
    }

    /// @notice Claim all unclaimed earnings as CC, with the payout bonus. Instant, no hold.
    function claimCC() external whenNotPaused nonReentrant returns (uint256 minted) {
        uint256 earned = unclaimed[msg.sender];
        if (earned == 0) revert NothingToClaim();
        head[msg.sender] = _accruals[msg.sender].length;
        unclaimed[msg.sender] = 0;
        minted = earned + (earned * pricing.ccPayoutBonusBps()) / 10_000;
        credit.mint(msg.sender, minted);
        emit ClaimedCC(msg.sender, earned, minted);
    }

    /// @notice Claim matured earnings as USDG at the fixed credit price.
    /// @param maxItems bound on accruals processed, to keep gas predictable (0 = no limit).
    function claimUSDG(uint256 maxItems) external whenNotPaused nonReentrant returns (uint256 paid) {
        Accrual[] storage a = _accruals[msg.sender];
        uint256 cutoff = block.timestamp - pricing.usdgHoldPeriod();
        uint256 i = head[msg.sender];
        uint256 end = maxItems == 0 ? a.length : _min(a.length, i + maxItems);
        uint256 earned;
        while (i < end && a[i].at <= cutoff) {
            earned += a[i].amount;
            i++;
        }
        if (earned == 0) revert NothingToClaim();
        head[msg.sender] = i;
        unclaimed[msg.sender] -= earned;
        paid = pricing.usdgForCredits(earned);
        usdg.safeTransfer(msg.sender, paid);
        emit ClaimedUSDG(msg.sender, earned, paid);
    }

    function accrualCount(address supplier) external view returns (uint256) {
        return _accruals[supplier].length;
    }

    /// @notice Admin can move surplus USDG back to the treasury.
    function withdrawUSDG(address to, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        usdg.safeTransfer(to, amount);
    }

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }
}
