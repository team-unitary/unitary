// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ComputeCredit} from "./ComputeCredit.sol";
import {BonusLedger} from "./BonusLedger.sol";

/// @dev The part of UNTR (an OpenZeppelin ERC20Burnable) this vault uses.
interface IBurnableToken {
    function burnFrom(address account, uint256 value) external;
    function totalSupply() external view returns (uint256);
}

/// @title UntrVault
/// @notice Pay with UNTR: the UNTR is burned straight from the payer's wallet and credits are minted, in one
///         transaction. The vault never holds UNTR, so nobody can keep or sell what was deposited.
///
///         UNTR has a market price, so the amount of credits comes from a quote signed by the backend (the same
///         number the user saw on Review). A signed quote is not trusted on its own. Onchain it is bounded by:
///         a price ceiling set by the admin, a cap per deposit, a cap per day and a cap in total. Those caps are
///         the most this contract can ever mint, even if the quote signer's key leaks.
///
///         The bonus is granted through BonusLedger, so it is compute-only and cannot be transferred.
contract UntrVault is AccessControl, Pausable, ReentrancyGuard, EIP712 {
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant QUOTE_SIGNER_ROLE = keccak256("QUOTE_SIGNER_ROLE");
    /// @notice `reason` on the BonusLedger grant.
    bytes32 public constant BONUS_REASON = keccak256("untr_deposit");
    bytes32 private constant QUOTE_TYPEHASH =
        keccak256("Quote(address user,uint256 untrAmount,uint256 credits,uint256 deadline,bytes32 nonce)");

    /// @notice The bonus can never be set above this (30%).
    uint256 public constant MAX_BONUS_BPS = 3000;
    /// @notice A quote must expire within this long, so old quotes cannot be stockpiled.
    uint256 public constant MAX_QUOTE_TTL = 15 minutes;

    /// @dev All credit amounts use 18 decimals, like CC. The caps count credits plus bonus.
    struct Limits {
        /// Price ceiling: the most credits one whole UNTR (1e18) may ever buy. 0 = deposits closed.
        uint256 maxCreditsPerUntr;
        /// Smallest deposit, in credits before bonus.
        uint256 minCredits;
        /// Largest single deposit, in credits plus bonus.
        uint256 maxCredits;
        /// Most credits plus bonus issued per UTC day.
        uint256 dailyCap;
        /// Most credits plus bonus this vault will ever issue. Raised by the admin as confidence grows.
        uint256 totalCap;
        /// Bonus on top of the credits, in basis points.
        uint256 bonusBps;
    }

    IBurnableToken public immutable untr;
    ComputeCredit public immutable credit;
    BonusLedger public immutable bonus;

    Limits public limits;
    /// @notice Credits plus bonus issued so far, in total and per UTC day.
    uint256 public totalIssued;
    mapping(uint256 => uint256) public issuedOnDay;
    /// @notice UNTR burned through this vault.
    uint256 public totalBurned;
    mapping(bytes32 => bool) public usedNonce;

    event UntrDeposited(address indexed user, uint256 untrAmount, uint256 credits, uint256 bonusCredits, bytes32 nonce);
    event UntrBurned(address indexed user, uint256 amount, uint256 totalBurned);
    event LimitsSet(Limits limits);

    error QuoteExpired();
    error DeadlineTooFar();
    error QuoteUsed();
    error BadSignature();
    error DepositsClosed();
    error PriceAboveCeiling();
    error BelowMinimum();
    error AboveMaximum();
    error DailyCapReached(uint256 remaining);
    error TotalCapReached(uint256 remaining);
    error BonusTooHigh();
    error BurnFailed();
    error ZeroAddress();

    constructor(
        address admin,
        IBurnableToken _untr,
        ComputeCredit _credit,
        BonusLedger _bonus,
        address quoteSigner,
        Limits memory _limits
    ) EIP712("Unitary UntrVault", "1") {
        if (admin == address(0) || address(_untr) == address(0) || quoteSigner == address(0)) revert ZeroAddress();
        untr = _untr;
        credit = _credit;
        bonus = _bonus;
        _setLimits(_limits);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        _grantRole(QUOTE_SIGNER_ROLE, quoteSigner);
    }

    // ---------------------------------------------------------------- admin

    function setLimits(Limits calldata l) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _setLimits(l);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // ---------------------------------------------------------------- views

    /// @notice Credits plus bonus that can still be issued today.
    function remainingToday() public view returns (uint256) {
        uint256 used = issuedOnDay[block.timestamp / 1 days];
        return limits.dailyCap > used ? limits.dailyCap - used : 0;
    }

    /// @notice Credits plus bonus that can still be issued before the total cap.
    function remainingTotal() public view returns (uint256) {
        return limits.totalCap > totalIssued ? limits.totalCap - totalIssued : 0;
    }

    /// @notice The EIP-712 hash the backend signs for a quote.
    function quoteDigest(address user, uint256 untrAmount, uint256 credits, uint256 deadline, bytes32 nonce)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(QUOTE_TYPEHASH, user, untrAmount, credits, deadline, nonce)));
    }

    // ---------------------------------------------------------------- user

    /// @notice Burn `untrAmount` UNTR from the caller and mint `credits` CC to them, plus the bonus.
    ///         The caller must have approved this vault for `untrAmount` UNTR.
    /// @param untrAmount UNTR to burn (18 decimals)
    /// @param credits    CC to mint, exactly as shown on Review
    /// @param deadline   the quote is valid until this time
    /// @param nonce      unique id of the quote; each quote can be used once
    /// @param signature  the backend's signature over the quote, bound to the caller
    function deposit(uint256 untrAmount, uint256 credits, uint256 deadline, bytes32 nonce, bytes calldata signature)
        external
        whenNotPaused
        nonReentrant
        returns (uint256 bonusCredits)
    {
        if (block.timestamp > deadline) revert QuoteExpired();
        if (deadline > block.timestamp + MAX_QUOTE_TTL) revert DeadlineTooFar();
        if (usedNonce[nonce]) revert QuoteUsed();
        address signer = ECDSA.recover(quoteDigest(msg.sender, untrAmount, credits, deadline, nonce), signature);
        if (!hasRole(QUOTE_SIGNER_ROLE, signer)) revert BadSignature();

        Limits memory l = limits;
        if (l.maxCreditsPerUntr == 0) revert DepositsClosed();
        if (untrAmount == 0 || credits * 1e18 > untrAmount * l.maxCreditsPerUntr) revert PriceAboveCeiling();
        if (credits < l.minCredits) revert BelowMinimum();
        bonusCredits = (credits * l.bonusBps) / 10_000;
        uint256 issued = credits + bonusCredits;
        if (issued > l.maxCredits) revert AboveMaximum();
        uint256 room = remainingToday();
        if (issued > room) revert DailyCapReached(room);
        room = remainingTotal();
        if (issued > room) revert TotalCapReached(room);

        usedNonce[nonce] = true;
        issuedOnDay[block.timestamp / 1 days] += issued;
        totalIssued += issued;
        totalBurned += untrAmount;

        // Burn straight from the payer. Check the supply really fell, so a token that only pretends to burn fails.
        uint256 supplyBefore = untr.totalSupply();
        untr.burnFrom(msg.sender, untrAmount);
        if (supplyBefore - untr.totalSupply() != untrAmount) revert BurnFailed();

        credit.mint(msg.sender, credits);
        if (bonusCredits > 0) bonus.grant(msg.sender, bonusCredits, BONUS_REASON, nonce);

        emit UntrBurned(msg.sender, untrAmount, totalBurned);
        emit UntrDeposited(msg.sender, untrAmount, credits, bonusCredits, nonce);
    }

    function _setLimits(Limits memory l) internal {
        if (l.bonusBps > MAX_BONUS_BPS) revert BonusTooHigh();
        limits = l;
        emit LimitsSet(l);
    }
}
