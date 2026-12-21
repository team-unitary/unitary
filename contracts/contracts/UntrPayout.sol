// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title UntrPayout
/// @notice Get paid in UNTR: a supplier hands in the USDG they claimed from PayoutVault and receives UNTR for it,
///         in one transaction. The USDG goes to the treasury; the UNTR comes from this contract's own balance,
///         which the treasury funds. This contract cannot mint anything and never touches PayoutVault.
///
///         UNTR has a market price, so the amount comes from a quote signed by the backend (the number the supplier
///         saw before signing). A signed quote is not trusted on its own. Onchain it is bounded by a price floor
///         (the most UNTR one USDG may ever buy), a cap per payout and a cap per day. With the contract's own UNTR
///         balance, those are the most that can leave it, even if the quote signer's key leaks.
contract UntrPayout is AccessControl, Pausable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant QUOTE_SIGNER_ROLE = keccak256("QUOTE_SIGNER_ROLE");
    bytes32 private constant QUOTE_TYPEHASH =
        keccak256("Quote(address user,uint256 usdgAmount,uint256 untrAmount,uint256 deadline,bytes32 nonce)");

    /// @notice A quote must expire within this long, so old quotes cannot be stockpiled.
    uint256 public constant MAX_QUOTE_TTL = 15 minutes;

    /// @dev USDG amounts are in USDG base units, UNTR amounts have 18 decimals.
    struct Limits {
        /// Price floor: the most UNTR (18 decimals) one USDG base unit may ever buy. 0 = payouts closed.
        uint256 maxUntrPerUsdgUnit;
        /// Smallest payout, in USDG.
        uint256 minUsdg;
        /// Largest single payout, in USDG.
        uint256 maxUsdg;
        /// Most USDG converted per UTC day.
        uint256 dailyCapUsdg;
    }

    IERC20 public immutable usdg;
    IERC20 public immutable untr;
    /// @notice Where the USDG handed in goes.
    address public treasury;

    Limits public limits;
    mapping(uint256 => uint256) public usdgOnDay;
    uint256 public totalUsdgIn;
    uint256 public totalUntrOut;
    mapping(bytes32 => bool) public usedNonce;

    event PaidInUntr(address indexed supplier, uint256 usdgAmount, uint256 untrAmount, bytes32 nonce);
    event LimitsSet(Limits limits);
    event TreasurySet(address treasury);

    error QuoteExpired();
    error DeadlineTooFar();
    error QuoteUsed();
    error BadSignature();
    error PayoutsClosed();
    error PriceBelowFloor();
    error BelowMinimum();
    error AboveMaximum();
    error DailyCapReached(uint256 remaining);
    error NotEnoughUntr(uint256 available);
    error ZeroAddress();

    constructor(address admin, IERC20 _usdg, IERC20 _untr, address _treasury, address quoteSigner, Limits memory _limits)
        EIP712("Unitary UntrPayout", "1")
    {
        if (
            admin == address(0) || address(_usdg) == address(0) || address(_untr) == address(0) || _treasury == address(0)
                || quoteSigner == address(0)
        ) revert ZeroAddress();
        usdg = _usdg;
        untr = _untr;
        treasury = _treasury;
        limits = _limits;
        emit LimitsSet(_limits);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        _grantRole(QUOTE_SIGNER_ROLE, quoteSigner);
    }

    // ---------------------------------------------------------------- admin

    function setLimits(Limits calldata l) external onlyRole(DEFAULT_ADMIN_ROLE) {
        limits = l;
        emit LimitsSet(l);
    }

    function setTreasury(address t) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (t == address(0)) revert ZeroAddress();
        treasury = t;
        emit TreasurySet(t);
    }

    /// @notice Admin can take UNTR that is not paid out yet (or any token sent here by mistake) back out.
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

    /// @notice UNTR this contract can still pay out.
    function available() public view returns (uint256) {
        return untr.balanceOf(address(this));
    }

    /// @notice USDG that can still be converted today.
    function remainingToday() public view returns (uint256) {
        uint256 used = usdgOnDay[block.timestamp / 1 days];
        return limits.dailyCapUsdg > used ? limits.dailyCapUsdg - used : 0;
    }

    /// @notice The EIP-712 hash the backend signs for a quote.
    function quoteDigest(address user, uint256 usdgAmount, uint256 untrAmount, uint256 deadline, bytes32 nonce)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(QUOTE_TYPEHASH, user, usdgAmount, untrAmount, deadline, nonce)));
    }

    // ---------------------------------------------------------------- supplier

    /// @notice Hand in `usdgAmount` USDG and receive `untrAmount` UNTR.
    ///         The caller must have approved this contract for `usdgAmount` USDG.
    /// @param usdgAmount USDG to hand in (goes to the treasury)
    /// @param untrAmount UNTR to receive, exactly as shown before signing
    /// @param deadline   the quote is valid until this time
    /// @param nonce      unique id of the quote; each quote can be used once
    /// @param signature  the backend's signature over the quote, bound to the caller
    function convert(uint256 usdgAmount, uint256 untrAmount, uint256 deadline, bytes32 nonce, bytes calldata signature)
        external
        whenNotPaused
        nonReentrant
    {
        if (block.timestamp > deadline) revert QuoteExpired();
        if (deadline > block.timestamp + MAX_QUOTE_TTL) revert DeadlineTooFar();
        if (usedNonce[nonce]) revert QuoteUsed();
        address signer = ECDSA.recover(quoteDigest(msg.sender, usdgAmount, untrAmount, deadline, nonce), signature);
        if (!hasRole(QUOTE_SIGNER_ROLE, signer)) revert BadSignature();

        Limits memory l = limits;
        if (l.maxUntrPerUsdgUnit == 0) revert PayoutsClosed();
        if (usdgAmount == 0 || untrAmount == 0 || untrAmount > usdgAmount * l.maxUntrPerUsdgUnit) revert PriceBelowFloor();
        if (usdgAmount < l.minUsdg) revert BelowMinimum();
        if (usdgAmount > l.maxUsdg) revert AboveMaximum();
        uint256 room = remainingToday();
        if (usdgAmount > room) revert DailyCapReached(room);
        uint256 have = available();
        if (untrAmount > have) revert NotEnoughUntr(have);

        usedNonce[nonce] = true;
        usdgOnDay[block.timestamp / 1 days] += usdgAmount;
        totalUsdgIn += usdgAmount;
        totalUntrOut += untrAmount;

        usdg.safeTransferFrom(msg.sender, treasury, usdgAmount);
        untr.safeTransfer(msg.sender, untrAmount);
        emit PaidInUntr(msg.sender, usdgAmount, untrAmount, nonce);
    }
}
