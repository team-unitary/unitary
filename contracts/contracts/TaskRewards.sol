// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title TaskRewards
/// @notice Pays a USDG reward to a wallet that completed a task on Unitary. The USDG comes from this contract's own
///         balance, which the treasury funds. This contract cannot mint anything and holds no user funds.
///
///         Whether a task is done is decided by the backend, which signs a claim for one wallet, one task and one
///         amount. A signed claim is not trusted on its own. Onchain it is bounded by a cap per claim, a cap per
///         day and a cap in total, and every wallet can claim each task once. With the contract's own USDG balance,
///         those are the most that can leave it, even if the claim signer's key leaks.
contract TaskRewards is AccessControl, Pausable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant CLAIM_SIGNER_ROLE = keccak256("CLAIM_SIGNER_ROLE");
    bytes32 private constant CLAIM_TYPEHASH = keccak256("Claim(address user,bytes32 taskId,uint256 amount,uint256 deadline)");

    /// @notice A signed claim must expire within this long, so old claims cannot be stockpiled.
    uint256 public constant MAX_CLAIM_TTL = 15 minutes;

    /// @dev All amounts are in USDG base units.
    struct Limits {
        /// Largest single reward. 0 = rewards closed.
        uint256 maxPerClaim;
        /// Most USDG paid out per UTC day.
        uint256 dailyCap;
        /// Most USDG this contract will ever pay out.
        uint256 totalCap;
    }

    IERC20 public immutable usdg;

    Limits public limits;
    mapping(uint256 => uint256) public paidOnDay;
    uint256 public totalPaid;
    /// @notice wallet => task id => already claimed.
    mapping(address => mapping(bytes32 => bool)) public claimed;

    event RewardClaimed(address indexed user, bytes32 indexed taskId, uint256 amount);
    event LimitsSet(Limits limits);

    error ClaimExpired();
    error DeadlineTooFar();
    error AlreadyClaimed();
    error BadSignature();
    error RewardsClosed();
    error ZeroAmount();
    error AboveMaximum();
    error DailyCapReached(uint256 remaining);
    error TotalCapReached(uint256 remaining);
    error NotEnoughUsdg(uint256 available);
    error ZeroAddress();

    constructor(address admin, IERC20 _usdg, address claimSigner, Limits memory _limits) EIP712("Unitary TaskRewards", "1") {
        if (admin == address(0) || address(_usdg) == address(0) || claimSigner == address(0)) revert ZeroAddress();
        usdg = _usdg;
        limits = _limits;
        emit LimitsSet(_limits);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        _grantRole(CLAIM_SIGNER_ROLE, claimSigner);
    }

    // ---------------------------------------------------------------- admin

    function setLimits(Limits calldata l) external onlyRole(DEFAULT_ADMIN_ROLE) {
        limits = l;
        emit LimitsSet(l);
    }

    /// @notice Admin can take USDG that is not paid out yet (or any token sent here by mistake) back out.
    function withdraw(IERC20 token, address to, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        token.safeTransfer(to, amount);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // ---------------------------------------------------------------- views

    /// @notice USDG this contract holds for rewards.
    function available() public view returns (uint256) {
        return usdg.balanceOf(address(this));
    }

    /// @notice USDG that can still be paid out today.
    function remainingToday() public view returns (uint256) {
        uint256 used = paidOnDay[block.timestamp / 1 days];
        return limits.dailyCap > used ? limits.dailyCap - used : 0;
    }

    /// @notice USDG that can still be paid out before the total cap.
    function remainingTotal() public view returns (uint256) {
        return limits.totalCap > totalPaid ? limits.totalCap - totalPaid : 0;
    }

    /// @notice The EIP-712 hash the backend signs for a claim.
    function claimDigest(address user, bytes32 taskId, uint256 amount, uint256 deadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(CLAIM_TYPEHASH, user, taskId, amount, deadline)));
    }

    // ---------------------------------------------------------------- user

    /// @notice Receive the USDG reward for a task the caller completed.
    /// @param taskId    id of the task; each wallet can claim each task once
    /// @param amount    USDG to receive, exactly as shown before signing
    /// @param deadline  the signed claim is valid until this time
    /// @param signature the backend's signature over the claim, bound to the caller
    function claim(bytes32 taskId, uint256 amount, uint256 deadline, bytes calldata signature) external whenNotPaused nonReentrant {
        if (block.timestamp > deadline) revert ClaimExpired();
        if (deadline > block.timestamp + MAX_CLAIM_TTL) revert DeadlineTooFar();
        if (claimed[msg.sender][taskId]) revert AlreadyClaimed();
        address signer = ECDSA.recover(claimDigest(msg.sender, taskId, amount, deadline), signature);
        if (!hasRole(CLAIM_SIGNER_ROLE, signer)) revert BadSignature();

        Limits memory l = limits;
        if (l.maxPerClaim == 0) revert RewardsClosed();
        if (amount == 0) revert ZeroAmount();
        if (amount > l.maxPerClaim) revert AboveMaximum();
        uint256 room = remainingToday();
        if (amount > room) revert DailyCapReached(room);
        room = remainingTotal();
        if (amount > room) revert TotalCapReached(room);
        uint256 have = available();
        if (amount > have) revert NotEnoughUsdg(have);

        claimed[msg.sender][taskId] = true;
        paidOnDay[block.timestamp / 1 days] += amount;
        totalPaid += amount;

        usdg.safeTransfer(msg.sender, amount);
        emit RewardClaimed(msg.sender, taskId, amount);
    }
}
