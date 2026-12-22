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
import {JobEscrow} from "./JobEscrow.sol";
import {PricingConfig} from "./PricingConfig.sol";

/// @title PayLater
/// @notice Rent now, pay later. A wallet deposits UNTR as collateral and rents GPUs straight from here, with no
///         credits of its own. When a rental ends, only what it actually used becomes the wallet's debt. The wallet
///         pays that back in USDG or in UNTR, and gets a cashback in USDG when it pays on time.
///
///         This contract opens the job in JobEscrow itself and pays for it with bonus credit it grants to itself
///         (it needs the granter role on BonusLedger). Bonus credit cannot be sent or sold, and what a job does not
///         use comes back here and is reused, so nothing lent can be taken out.
///
///         UNTR has a market price, so how much a deposit can back, and how much UNTR settles a debt, come from
///         terms signed by the backend. Signed terms are not trusted on their own. Onchain they are bounded by a cap
///         per wallet, a cap on everything owed at once, and a floor on how much UNTR must back a dollar. A deposit
///         can only be taken when its debt is overdue past the grace period, and only up to what the terms name.
contract PayLater is AccessControl, Pausable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant TERMS_SIGNER_ROLE = keccak256("TERMS_SIGNER_ROLE");

    /// @notice Signed terms are valid for at most this long.
    uint256 public constant MAX_TERMS_TTL = 15 minutes;
    /// @notice Days after the due date before a deposit can be taken.
    uint64 public constant GRACE = 3 days;
    /// @notice Credit wei per USDG unit: 1 credit (1e18) is $0.01 (10_000 USDG units).
    uint256 public constant CREDIT_PER_USDG_UNIT = 1e14;
    uint16 public constant MAX_CASHBACK_BPS = 2000;

    bytes32 private constant LINE_TYPEHASH = keccak256("Line(address user,uint256 limit,uint256 deadline)");
    bytes32 private constant SETTLE_TYPEHASH =
        keccak256("Settle(address user,uint256 nonce,uint256 usdgAmount,uint256 untrAmount,uint8 kind,uint256 deadline)");
    bytes32 private constant REASON_RENT = keccak256("pay_later");

    struct Limits {
        uint256 maxLine; // most one wallet may owe, in USDG units
        uint256 maxOutstanding; // most all wallets may owe at once, in USDG units
        uint64 term; // seconds from a wallet's first rental to its due date
        uint16 cashbackBps; // share of an on-time payment given back in USDG
        uint256 minUntrPerUsdg; // least UNTR (wei) deposited per whole USDG owed, whatever the signed terms say
    }

    struct Account {
        uint256 staked; // UNTR deposited
        uint256 debt; // credits used by ended rentals and not yet paid
        uint256 reserved; // credits locked in rentals that are still running
        uint64 dueAt; // when the debt is due; 0 with nothing owed and nothing running
        uint64 nonce; // counts UNTR settlements, so signed terms cannot be reused
        bool blocked;
    }

    IERC20 public immutable untr;
    IERC20 public immutable usdg;
    BonusLedger public immutable bonus;
    JobEscrow public immutable escrow;
    PricingConfig public immutable pricing;

    address public treasury;
    Limits public limits;
    mapping(address => Account) public accounts;
    mapping(uint256 => address) public ownerOfJob;
    mapping(uint256 => uint256) public lockedOf;
    mapping(uint256 => bool) public collected;
    /// @notice Credits owed or reserved over all wallets.
    uint256 public outstanding;
    uint256 public totalStaked;

    event Staked(address indexed user, uint256 amount, uint256 staked);
    event Unstaked(address indexed user, uint256 amount, uint256 staked);
    event Rented(uint256 indexed jobId, address indexed user, bytes32 indexed listingId, uint64 mins, uint256 cost, uint64 dueAt);
    event ToppedUp(uint256 indexed jobId, address indexed user, uint64 mins, uint256 cost);
    event Collected(uint256 indexed jobId, address indexed user, uint256 used, uint256 released);
    event Repaid(address indexed user, address indexed payer, uint256 credits, uint256 usdgPaid, uint256 untrPaid, uint256 cashback);
    event Seized(address indexed user, uint256 credits, uint256 untrTaken, uint256 untrOwed, bool blocked);
    event LimitsSet(Limits limits);
    event TreasurySet(address treasury);
    event BlockCleared(address indexed user);
    event CashbackPoolWithdrawn(address indexed to, uint256 amount);

    error ZeroAmount();
    error ZeroAddress();
    error BadLimits();
    error Blocked();
    error Overdue();
    error NotOverdue();
    error InUse();
    error NothingOwed();
    error BadSignature();
    error Expired();
    error OverLine();
    error OverOutstanding();
    error StakeTooSmall();
    error NotJobOwner();
    error StillOpen();
    error AlreadyCollected();
    error BadAmount();

    constructor(
        address admin,
        IERC20 _untr,
        IERC20 _usdg,
        JobEscrow _escrow,
        address _treasury,
        address termsSigner,
        Limits memory _limits
    ) EIP712("Unitary PayLater", "2") {
        if (admin == address(0) || _treasury == address(0) || termsSigner == address(0)) revert ZeroAddress();
        untr = _untr;
        usdg = _usdg;
        escrow = _escrow;
        bonus = _escrow.bonus();
        pricing = _escrow.pricing();
        treasury = _treasury;
        _setLimits(_limits);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        _grantRole(TERMS_SIGNER_ROLE, termsSigner);
    }

    // ---------------------------------------------------------------- admin

    function setLimits(Limits calldata l) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _setLimits(l);
    }

    function setTreasury(address t) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (t == address(0)) revert ZeroAddress();
        treasury = t;
        emit TreasurySet(t);
    }

    /// @notice Let a wallet that was blocked after an unpaid debt rent again.
    function clearBlock(address user) external onlyRole(DEFAULT_ADMIN_ROLE) {
        accounts[user].blocked = false;
        emit BlockCleared(user);
    }

    /// @notice Take USDG out of the cashback pool. This contract holds no other USDG: payments go to the treasury.
    function withdrawCashbackPool(address to, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (to == address(0)) revert ZeroAddress();
        usdg.safeTransfer(to, amount);
        emit CashbackPoolWithdrawn(to, amount);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // ---------------------------------------------------------------- views

    /// @notice What `user` owes right now, in USDG units (rounded up).
    function owed(address user) public view returns (uint256) {
        return _toUsdg(accounts[user].debt);
    }

    function lineDigest(address user, uint256 limit, uint256 deadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(LINE_TYPEHASH, user, limit, deadline)));
    }

    function settleDigest(address user, uint256 nonce, uint256 usdgAmount, uint256 untrAmount, uint8 kind, uint256 deadline)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(SETTLE_TYPEHASH, user, nonce, usdgAmount, untrAmount, kind, deadline)));
    }

    // ---------------------------------------------------------------- deposit

    /// @notice Deposit UNTR as collateral. Needs an allowance for this contract.
    function stake(uint256 amount) external whenNotPaused nonReentrant {
        if (amount == 0) revert ZeroAmount();
        untr.safeTransferFrom(msg.sender, address(this), amount);
        Account storage a = accounts[msg.sender];
        a.staked += amount;
        totalStaked += amount;
        emit Staked(msg.sender, amount, a.staked);
    }

    /// @notice Take UNTR back. Only with nothing owed and no rental running. Works while paused.
    function unstake(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        Account storage a = accounts[msg.sender];
        if (a.debt != 0 || a.reserved != 0) revert InUse();
        a.staked -= amount; // reverts when it is more than the deposit
        totalStaked -= amount;
        untr.safeTransfer(msg.sender, amount);
        emit Unstaked(msg.sender, amount, a.staked);
    }

    // ---------------------------------------------------------------- rent

    /// @notice Rent a listing for `mins` minutes against the caller's deposit. `limit` is the most the caller may owe
    ///         (USDG units), signed by the backend from the deposit's value. Unused minutes never become debt.
    function rent(bytes32 listingId, uint64 mins, bytes32 specRef, uint256 limit, uint256 deadline, bytes calldata signature)
        external
        whenNotPaused
        nonReentrant
        returns (uint256 jobId)
    {
        _checkLine(msg.sender, limit, deadline, signature);
        uint256 cost = pricing.getListing(listingId).ccPerMinute * mins;
        Account storage a = _reserve(msg.sender, cost, limit);
        jobId = escrow.openJob(listingId, mins, specRef);
        ownerOfJob[jobId] = msg.sender;
        lockedOf[jobId] = cost;
        emit Rented(jobId, msg.sender, listingId, mins, cost, a.dueAt);
    }

    /// @notice Add time to a rental opened here. Only its owner.
    function topUp(uint256 jobId, uint64 mins, uint256 limit, uint256 deadline, bytes calldata signature)
        external
        whenNotPaused
        nonReentrant
    {
        if (ownerOfJob[jobId] != msg.sender) revert NotJobOwner();
        _checkLine(msg.sender, limit, deadline, signature);
        uint256 cost = escrow.getJob(jobId).ratePerMinute * mins;
        _reserve(msg.sender, cost, limit);
        escrow.topUp(jobId, mins);
        lockedOf[jobId] += cost;
        emit ToppedUp(jobId, msg.sender, mins, cost);
    }

    /// @notice The owner's exit when the platform is silent: the same two steps as JobEscrow.
    function requestClose(uint256 jobId) external {
        if (ownerOfJob[jobId] != msg.sender) revert NotJobOwner();
        escrow.requestClose(jobId);
    }

    function forceClose(uint256 jobId) external nonReentrant {
        if (ownerOfJob[jobId] != msg.sender) revert NotJobOwner();
        escrow.forceClose(jobId);
        _collect(jobId);
    }

    /// @notice After a rental ended: what it used becomes its owner's debt, the rest is released. Anyone; once per job.
    function collect(uint256 jobId) external nonReentrant {
        _collect(jobId);
    }

    // ---------------------------------------------------------------- pay back

    /// @notice Pay `usdgAmount` of `user`'s debt in USDG (anyone may pay; more than is owed pays it all).
    ///         Paid on time, the cashback share of the payment goes to the user and the rest to the treasury, so a
    ///         user paying their own debt simply pays that much less. Works while paused.
    function repay(address user, uint256 usdgAmount) external nonReentrant {
        Account storage a = accounts[user];
        uint256 due = _toUsdg(a.debt);
        if (due == 0) revert NothingOwed();
        if (usdgAmount == 0) revert ZeroAmount();
        if (usdgAmount > due) usdgAmount = due;
        (uint256 credits, uint256 cashback) = _clear(a, usdgAmount);
        usdg.safeTransferFrom(msg.sender, treasury, usdgAmount - cashback);
        if (cashback > 0 && user != msg.sender) usdg.safeTransferFrom(msg.sender, user, cashback);
        emit Repaid(user, msg.sender, credits, usdgAmount - (user == msg.sender ? cashback : 0), 0, cashback);
    }

    /// @notice Pay `usdgAmount` of the caller's debt with `untrAmount` UNTR at a price signed by the backend, from the
    ///         wallet or from the deposit. Paid on time, the cashback is sent in USDG from this contract's cashback
    ///         pool, as far as the pool reaches. Works while paused.
    function repayWithUntr(uint256 usdgAmount, uint256 untrAmount, bool fromStake, uint256 deadline, bytes calldata signature)
        external
        nonReentrant
    {
        Account storage a = accounts[msg.sender];
        uint256 due = _toUsdg(a.debt);
        if (due == 0) revert NothingOwed();
        if (usdgAmount == 0 || untrAmount == 0) revert ZeroAmount();
        if (usdgAmount > due) revert BadAmount();
        _checkDeadline(deadline);
        _checkSigner(settleDigest(msg.sender, a.nonce, usdgAmount, untrAmount, 0, deadline), signature);
        // The deposit floor is at least four times the UNTR a dollar is worth, so a dollar is never settled for less
        // than a quarter of it, whatever the signed price says.
        if (untrAmount * 1e6 < usdgAmount * limits.minUntrPerUsdg / 4) revert BadAmount();
        a.nonce++;
        if (fromStake) {
            a.staked -= untrAmount; // reverts when the deposit is too small
            totalStaked -= untrAmount;
            untr.safeTransfer(treasury, untrAmount);
        } else {
            untr.safeTransferFrom(msg.sender, treasury, untrAmount);
        }
        (uint256 credits, uint256 cashback) = _clear(a, usdgAmount);
        uint256 pool = usdg.balanceOf(address(this));
        if (cashback > pool) cashback = pool;
        if (cashback > 0) usdg.safeTransfer(msg.sender, cashback);
        emit Repaid(msg.sender, msg.sender, credits, 0, untrAmount, cashback);
    }

    /// @notice Close an overdue debt out of the deposit. Only after the grace period, with terms that name the whole
    ///         debt and the UNTR it is worth (with the late charge). A deposit that does not cover it is taken whole
    ///         and the wallet is blocked.
    function seize(address user, uint256 usdgAmount, uint256 untrAmount, uint256 deadline, bytes calldata signature)
        external
        nonReentrant
    {
        Account storage a = accounts[user];
        uint256 due = _toUsdg(a.debt);
        if (due == 0) revert NothingOwed();
        if (a.dueAt == 0 || block.timestamp <= uint256(a.dueAt) + GRACE) revert NotOverdue();
        if (usdgAmount != due) revert BadAmount();
        _checkDeadline(deadline);
        _checkSigner(settleDigest(user, a.nonce, usdgAmount, untrAmount, 1, deadline), signature);
        a.nonce++;
        uint256 take = untrAmount < a.staked ? untrAmount : a.staked;
        bool short = take < untrAmount;
        uint256 credits = a.debt;
        a.debt = 0;
        outstanding -= credits;
        if (a.reserved == 0) a.dueAt = 0;
        if (short) a.blocked = true;
        a.staked -= take;
        totalStaked -= take;
        if (take > 0) untr.safeTransfer(treasury, take);
        emit Seized(user, credits, take, untrAmount, short);
    }

    // ---------------------------------------------------------------- internal

    function _setLimits(Limits memory l) internal {
        if (l.maxLine > l.maxOutstanding || l.term == 0 || l.cashbackBps > MAX_CASHBACK_BPS || l.minUntrPerUsdg == 0) revert BadLimits();
        limits = l;
        emit LimitsSet(l);
    }

    /// Put `cost` more credits on `user`'s tab, inside every limit, and make sure this contract holds them.
    function _reserve(address user, uint256 cost, uint256 limit) internal returns (Account storage a) {
        if (cost == 0) revert ZeroAmount();
        a = accounts[user];
        if (a.blocked) revert Blocked();
        if (a.dueAt != 0 && block.timestamp > a.dueAt && a.debt != 0) revert Overdue();
        Limits memory l = limits;
        uint256 exposure = _toUsdg(a.debt + a.reserved + cost);
        if (exposure > limit || exposure > l.maxLine) revert OverLine();
        if (_toUsdg(outstanding + cost) > l.maxOutstanding) revert OverOutstanding();
        if (a.staked * 1e6 < exposure * l.minUntrPerUsdg) revert StakeTooSmall();
        a.reserved += cost;
        outstanding += cost;
        if (a.dueAt == 0) a.dueAt = uint64(block.timestamp) + l.term;
        // Credits that earlier rentals did not use are still here; grant only what is missing.
        uint256 have = bonus.available(address(this));
        if (have < cost) bonus.grant(address(this), cost - have, REASON_RENT, bytes32(uint256(uint160(user))));
    }

    function _collect(uint256 jobId) internal {
        address user = ownerOfJob[jobId];
        if (user == address(0)) revert NotJobOwner();
        if (collected[jobId]) revert AlreadyCollected();
        JobEscrow.Job memory j = escrow.getJob(jobId);
        if (j.status == JobEscrow.Status.Open) revert StillOpen();
        collected[jobId] = true;
        uint256 locked = lockedOf[jobId];
        // Everything the job burned was paid by this contract, also minutes the settler added on its own.
        uint256 used = j.bonusUsed + j.ccBurned;
        lockedOf[jobId] = 0;
        Account storage a = accounts[user];
        a.reserved -= locked;
        a.debt += used;
        outstanding = outstanding + used - locked;
        if (a.debt == 0 && a.reserved == 0) a.dueAt = 0;
        emit Collected(jobId, user, used, locked > used ? locked - used : 0);
    }

    /// Take `usdgAmount` off the debt. Returns the credits cleared and the USDG cashback an on-time payment earns.
    function _clear(Account storage a, uint256 usdgAmount) internal returns (uint256 credits, uint256 cashback) {
        credits = usdgAmount * CREDIT_PER_USDG_UNIT;
        if (credits > a.debt) credits = a.debt;
        if (block.timestamp <= a.dueAt) cashback = (usdgAmount * limits.cashbackBps) / 10_000;
        a.debt -= credits;
        outstanding -= credits;
        if (a.debt == 0 && a.reserved == 0) a.dueAt = 0;
    }

    function _toUsdg(uint256 credits) internal pure returns (uint256) {
        return (credits + CREDIT_PER_USDG_UNIT - 1) / CREDIT_PER_USDG_UNIT;
    }

    function _checkLine(address user, uint256 limit, uint256 deadline, bytes calldata signature) internal view {
        _checkDeadline(deadline);
        _checkSigner(lineDigest(user, limit, deadline), signature);
    }

    function _checkDeadline(uint256 deadline) internal view {
        if (block.timestamp > deadline) revert Expired();
        if (deadline > block.timestamp + MAX_TERMS_TTL) revert Expired();
    }

    function _checkSigner(bytes32 digest, bytes calldata signature) internal view {
        if (!hasRole(TERMS_SIGNER_ROLE, ECDSA.recover(digest, signature))) revert BadSignature();
    }
}
