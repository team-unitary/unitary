// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {BonusLedger} from "./BonusLedger.sol";

/// @title PayLater
/// @notice Rent now, pay later. A wallet stakes UNTR, borrows compute credits against it, and pays the loan back in
///         USDG or in UNTR before the due date. The stake is held here until the loan is paid.
///
///         What is lent is bonus credit (BonusLedger): it can be spent on compute and nothing else, so a loan cannot
///         be withdrawn or sold. This contract needs the granter role on BonusLedger for that.
///
///         UNTR has a market price, so how much can be borrowed against a stake, and how much UNTR settles a debt,
///         come from terms signed by the backend. Signed terms are not trusted on their own. Onchain they are
///         bounded by: one loan per wallet, a cap per loan, a cap on everything lent at once, a ceiling on the fee,
///         a longest term, and a floor on how much UNTR must back a dollar. A stake can only be taken when its loan
///         is overdue past the grace period, and only up to what the signed terms name.
contract PayLater is AccessControl, Pausable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant TERMS_SIGNER_ROLE = keccak256("TERMS_SIGNER_ROLE");

    bytes32 private constant BORROW_TYPEHASH =
        keccak256("Borrow(address user,uint256 nonce,uint256 principal,uint256 fee,uint256 minStake,uint64 dueAt,uint256 deadline)");
    bytes32 private constant SETTLE_TYPEHASH = keccak256("Settle(address user,uint256 nonce,uint256 untrAmount,uint8 kind,uint256 deadline)");

    /// @notice Signed terms must expire within this long, so old prices cannot be stockpiled.
    uint256 public constant MAX_TERMS_TTL = 15 minutes;
    /// @notice After the due date a loan can still be paid for this long before the stake can be taken.
    uint256 public constant GRACE = 3 days;
    /// @notice USDG base units (6 decimals) per whole credit: 1 credit = $0.01.
    uint256 public constant USDG_PER_CREDIT = 10_000;

    uint8 private constant KIND_REPAY = 0;
    uint8 private constant KIND_SEIZE = 1;

    /// @dev Amounts are in USDG base units unless a name says otherwise.
    struct Limits {
        /// Smallest loan. Keeps dust loans out.
        uint256 minPrincipal;
        /// Largest loan. 0 = lending closed.
        uint256 maxPrincipal;
        /// Most principal owed to this contract at one time, over all wallets.
        uint256 maxOutstanding;
        /// Largest fee, in basis points of the principal.
        uint16 maxFeeBps;
        /// Longest time from borrowing to the due date.
        uint64 maxTerm;
        /// Least UNTR (18 decimals) that must be staked per whole USDG borrowed. A floor under the signed terms:
        /// it holds even if the signer is wrong about the price.
        uint256 minUntrPerUsdg;
    }

    struct Loan {
        /// USDG borrowed (the credits granted, at $0.01 each).
        uint256 principal;
        /// Fixed fee, set when borrowing. Owed in full, also when paying early.
        uint256 fee;
        uint64 borrowedAt;
        uint64 dueAt;
    }

    IERC20 public immutable untr;
    IERC20 public immutable usdg;
    BonusLedger public immutable bonus;

    /// @notice Receives repayments and stakes taken from loans that were not paid.
    address public treasury;
    Limits public limits;

    mapping(address => uint256) public staked;
    mapping(address => Loan) private _loans;
    /// @notice Loans a wallet has taken so far. Part of the signed terms, so terms cannot be used twice.
    mapping(address => uint256) public nonces;
    /// @notice A wallet whose stake did not cover its unpaid loan. It cannot borrow again until the admin clears it.
    mapping(address => bool) public blocked;
    /// @notice Principal owed right now, over all wallets.
    uint256 public outstanding;
    uint256 public totalStaked;

    event Staked(address indexed user, uint256 amount, uint256 staked);
    event Unstaked(address indexed user, uint256 amount, uint256 staked);
    event Borrowed(address indexed user, uint256 indexed nonce, uint256 principal, uint256 fee, uint256 credits, uint64 dueAt);
    event Repaid(address indexed user, uint256 indexed nonce, address payer, uint256 usdgPaid, uint256 untrPaid);
    event Seized(address indexed user, uint256 indexed nonce, uint256 untrTaken, uint256 untrOwed, bool blocked);
    event LimitsSet(Limits limits);
    event TreasurySet(address treasury);
    event BlockCleared(address indexed user);

    error ZeroAddress();
    error ZeroAmount();
    error TermsExpired();
    error DeadlineTooFar();
    error BadSignature();
    error LendingClosed();
    error LoanOpen();
    error NoLoan();
    error Blocked();
    error BelowMinimum();
    error AboveMaximum();
    error FeeTooHigh();
    error BadDueDate();
    error OutstandingCapReached(uint256 remaining);
    error StakeTooSmall(uint256 needed);
    error NotOverdue(uint256 seizableAt);
    error NotEnoughStake();

    constructor(address admin, IERC20 _untr, IERC20 _usdg, BonusLedger _bonus, address _treasury, address termsSigner, Limits memory _limits)
        EIP712("Unitary PayLater", "1")
    {
        if (
            admin == address(0) || address(_untr) == address(0) || address(_usdg) == address(0) || address(_bonus) == address(0)
                || _treasury == address(0) || termsSigner == address(0)
        ) revert ZeroAddress();
        untr = _untr;
        usdg = _usdg;
        bonus = _bonus;
        treasury = _treasury;
        limits = _limits;
        emit TreasurySet(_treasury);
        emit LimitsSet(_limits);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        _grantRole(TERMS_SIGNER_ROLE, termsSigner);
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

    /// @notice Let a wallet borrow again after an unpaid loan.
    function clearBlock(address user) external onlyRole(DEFAULT_ADMIN_ROLE) {
        blocked[user] = false;
        emit BlockCleared(user);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // ---------------------------------------------------------------- views

    function loanOf(address user) external view returns (Loan memory) {
        return _loans[user];
    }

    /// @notice USDG the wallet owes right now: principal plus the fixed fee. 0 = no loan.
    function owed(address user) public view returns (uint256) {
        Loan storage l = _loans[user];
        return l.principal + l.fee;
    }

    /// @notice When the stake behind this wallet's loan can be taken. 0 = no loan.
    function seizableAt(address user) public view returns (uint256) {
        Loan storage l = _loans[user];
        return l.principal == 0 ? 0 : uint256(l.dueAt) + GRACE;
    }

    function borrowDigest(address user, uint256 nonce, uint256 principal, uint256 fee, uint256 minStake, uint64 dueAt, uint256 deadline)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(BORROW_TYPEHASH, user, nonce, principal, fee, minStake, dueAt, deadline)));
    }

    function settleDigest(address user, uint256 nonce, uint256 untrAmount, uint8 kind, uint256 deadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(SETTLE_TYPEHASH, user, nonce, untrAmount, kind, deadline)));
    }

    // ---------------------------------------------------------------- stake

    /// @notice Stake UNTR. It backs the next loan and stays yours.
    function stake(uint256 amount) external whenNotPaused nonReentrant {
        if (amount == 0) revert ZeroAmount();
        staked[msg.sender] += amount;
        totalStaked += amount;
        untr.safeTransferFrom(msg.sender, address(this), amount);
        emit Staked(msg.sender, amount, staked[msg.sender]);
    }

    /// @notice Take staked UNTR back. Only while no loan is open. Works while paused, so a stake is never stuck.
    function unstake(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (_loans[msg.sender].principal != 0) revert LoanOpen();
        if (staked[msg.sender] < amount) revert NotEnoughStake();
        staked[msg.sender] -= amount;
        totalStaked -= amount;
        untr.safeTransfer(msg.sender, amount);
        emit Unstaked(msg.sender, amount, staked[msg.sender]);
    }

    // ---------------------------------------------------------------- borrow

    /// @notice Borrow compute credits against the caller's stake.
    /// @param principal USDG borrowed; the credits granted are principal / $0.01
    /// @param fee       fixed fee in USDG, owed with the principal
    /// @param minStake  UNTR the signed terms require to be staked for this loan
    /// @param dueAt     when the loan is due
    /// @param deadline  the signed terms are valid until this time
    /// @param signature the backend's signature over the terms, bound to the caller and this loan
    function borrow(uint256 principal, uint256 fee, uint256 minStake, uint64 dueAt, uint256 deadline, bytes calldata signature)
        external
        whenNotPaused
        nonReentrant
    {
        _checkDeadline(deadline);
        if (blocked[msg.sender]) revert Blocked();
        if (_loans[msg.sender].principal != 0) revert LoanOpen();
        uint256 nonce = nonces[msg.sender];
        _checkSigner(borrowDigest(msg.sender, nonce, principal, fee, minStake, dueAt, deadline), signature);

        Limits memory l = limits;
        if (l.maxPrincipal == 0) revert LendingClosed();
        if (principal == 0) revert ZeroAmount();
        if (principal < l.minPrincipal) revert BelowMinimum();
        if (principal > l.maxPrincipal) revert AboveMaximum();
        if (fee * 10_000 > principal * l.maxFeeBps) revert FeeTooHigh();
        if (dueAt <= block.timestamp || dueAt > block.timestamp + l.maxTerm) revert BadDueDate();
        uint256 room = l.maxOutstanding > outstanding ? l.maxOutstanding - outstanding : 0;
        if (principal > room) revert OutstandingCapReached(room);
        // The stake must cover what the signed terms ask for, and never less than the admin's floor.
        uint256 floor = (principal * l.minUntrPerUsdg) / 1e6;
        uint256 needed = minStake > floor ? minStake : floor;
        if (staked[msg.sender] < needed) revert StakeTooSmall(needed);

        nonces[msg.sender] = nonce + 1;
        _loans[msg.sender] = Loan({principal: principal, fee: fee, borrowedAt: uint64(block.timestamp), dueAt: dueAt});
        outstanding += principal;

        uint256 credits = (principal * 1e18) / USDG_PER_CREDIT;
        bonus.grant(msg.sender, credits, keccak256("pay_later"), bytes32(nonce));
        emit Borrowed(msg.sender, nonce, principal, fee, credits, dueAt);
    }

    // ---------------------------------------------------------------- repay

    /// @notice Pay a wallet's loan in USDG: principal plus fee, to the treasury. Anyone can pay for anyone.
    ///         Works while paused, and after the due date for as long as the stake has not been taken.
    function repay(address user) external nonReentrant {
        uint256 amount = owed(user);
        if (amount == 0) revert NoLoan();
        uint256 nonce = _close(user);
        usdg.safeTransferFrom(msg.sender, treasury, amount);
        emit Repaid(user, nonce, msg.sender, amount, 0);
    }

    /// @notice Pay the caller's loan in UNTR, at the signed price.
    /// @param untrAmount UNTR that settles the whole loan, from the signed terms
    /// @param fromStake  take it from the caller's stake instead of the wallet
    function repayWithUntr(uint256 untrAmount, bool fromStake, uint256 deadline, bytes calldata signature) external nonReentrant {
        _checkDeadline(deadline);
        if (untrAmount == 0) revert ZeroAmount();
        if (_loans[msg.sender].principal == 0) revert NoLoan();
        // nonces was raised when the loan opened, so the open loan is nonce - 1.
        _checkSigner(settleDigest(msg.sender, nonces[msg.sender] - 1, untrAmount, KIND_REPAY, deadline), signature);
        uint256 nonce = _close(msg.sender);
        if (fromStake) {
            if (staked[msg.sender] < untrAmount) revert NotEnoughStake();
            staked[msg.sender] -= untrAmount;
            totalStaked -= untrAmount;
            untr.safeTransfer(treasury, untrAmount);
        } else {
            untr.safeTransferFrom(msg.sender, treasury, untrAmount);
        }
        emit Repaid(msg.sender, nonce, msg.sender, 0, untrAmount);
    }

    /// @notice Close a loan that is overdue past the grace period by taking UNTR from its stake. Anyone can send
    ///         this with signed terms. What is left of the stake stays with the wallet. If the stake does not cover
    ///         what is owed, all of it is taken and the wallet cannot borrow again.
    /// @param untrAmount UNTR owed for the loan (with the late charge), from the signed terms
    function seize(address user, uint256 untrAmount, uint256 deadline, bytes calldata signature) external nonReentrant {
        _checkDeadline(deadline);
        if (untrAmount == 0) revert ZeroAmount();
        uint256 at = seizableAt(user);
        if (at == 0) revert NoLoan();
        if (block.timestamp <= at) revert NotOverdue(at);
        _checkSigner(settleDigest(user, nonces[user] - 1, untrAmount, KIND_SEIZE, deadline), signature);
        uint256 nonce = _close(user);

        uint256 have = staked[user];
        uint256 take = untrAmount < have ? untrAmount : have;
        bool short = take < untrAmount;
        if (short) blocked[user] = true;
        staked[user] = have - take;
        totalStaked -= take;
        if (take > 0) untr.safeTransfer(treasury, take);
        emit Seized(user, nonce, take, untrAmount, short);
    }

    // ---------------------------------------------------------------- internal

    function _close(address user) internal returns (uint256 nonce) {
        outstanding -= _loans[user].principal;
        delete _loans[user];
        return nonces[user] - 1;
    }

    function _checkDeadline(uint256 deadline) internal view {
        if (block.timestamp > deadline) revert TermsExpired();
        if (deadline > block.timestamp + MAX_TERMS_TTL) revert DeadlineTooFar();
    }

    function _checkSigner(bytes32 digest, bytes calldata signature) internal view {
        if (!hasRole(TERMS_SIGNER_ROLE, ECDSA.recover(digest, signature))) revert BadSignature();
    }
}
