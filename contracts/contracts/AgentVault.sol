// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ComputeCredit} from "./ComputeCredit.sol";
import {JobEscrow} from "./JobEscrow.sol";

/// @title AgentVault
/// @notice A spending limit for the owner's automation agent. The owner deposits the credits the agent may spend;
///         that deposit is the limit. The agent (AGENT_ROLE, a backend key) can only turn an owner's balance into
///         GPU rentals for that same owner through JobEscrow. It can never withdraw, send or reassign credits.
///         Whatever a rental does not use comes back to the owner's balance, and the owner can withdraw at any
///         time: there is no pause and no admin path to user funds.
contract AgentVault is AccessControl, ReentrancyGuard {
    bytes32 public constant AGENT_ROLE = keccak256("AGENT_ROLE");

    ComputeCredit public immutable credit;
    JobEscrow public immutable escrow;

    /// @notice Credits the agent may still spend for each owner.
    mapping(address => uint256) public balanceOf;
    /// @notice The owner each job was rented for.
    mapping(uint256 => address) public ownerOfJob;
    /// @notice Credits this vault locked in a job that have not been accounted back yet.
    mapping(uint256 => uint256) public lockedOf;
    mapping(uint256 => bool) public collected;

    event Deposited(address indexed owner, uint256 amount, uint256 balance);
    event Withdrawn(address indexed owner, uint256 amount, uint256 balance);
    event AgentRented(uint256 indexed jobId, address indexed owner, bytes32 indexed listingId, uint64 mins, uint256 cost);
    event AgentToppedUp(uint256 indexed jobId, address indexed owner, uint64 mins, uint256 cost);
    event Collected(uint256 indexed jobId, address indexed owner, uint256 refunded);

    error ZeroAmount();
    error NotJobOwner();
    error StillOpen();
    error AlreadyCollected();
    error OverLimit();

    /// @param agent The backend key that rents for owners. The admin can replace it; neither can reach user funds.
    constructor(address admin, ComputeCredit _credit, JobEscrow _escrow, address agent) {
        credit = _credit;
        escrow = _escrow;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(AGENT_ROLE, agent);
    }

    // ---------------------------------------------------------------- owner

    /// @notice Give the agent `amount` more credits to spend. Needs an allowance for this contract.
    function deposit(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        credit.transferFrom(msg.sender, address(this), amount);
        balanceOf[msg.sender] += amount;
        emit Deposited(msg.sender, amount, balanceOf[msg.sender]);
    }

    /// @notice Take unspent credits back. Always available.
    function withdraw(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        balanceOf[msg.sender] -= amount; // reverts when it is more than the balance
        credit.transfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount, balanceOf[msg.sender]);
    }

    /// @notice The owner's exit when the platform is silent: same two steps as JobEscrow, for a job rented here.
    function requestClose(uint256 jobId) external {
        if (ownerOfJob[jobId] != msg.sender) revert NotJobOwner();
        escrow.requestClose(jobId);
    }

    function forceClose(uint256 jobId) external nonReentrant {
        if (ownerOfJob[jobId] != msg.sender) revert NotJobOwner();
        escrow.forceClose(jobId);
        _collect(jobId);
    }

    // ---------------------------------------------------------------- agent

    /// @notice Rent for `owner` out of the owner's own balance. The job's unused credits return to that balance.
    function rentFor(address owner, bytes32 listingId, uint64 mins, bytes32 specRef)
        external
        onlyRole(AGENT_ROLE)
        nonReentrant
        returns (uint256 jobId)
    {
        uint256 before = credit.balanceOf(address(this));
        credit.approve(address(escrow), balanceOf[owner]);
        jobId = escrow.openJob(listingId, mins, specRef);
        credit.approve(address(escrow), 0);
        uint256 cost = before - credit.balanceOf(address(this));
        if (cost > balanceOf[owner]) revert OverLimit();
        balanceOf[owner] -= cost;
        ownerOfJob[jobId] = owner;
        lockedOf[jobId] = cost;
        emit AgentRented(jobId, owner, listingId, mins, cost);
    }

    /// @notice Add time to a job rented here, from its owner's balance. The owner can call it too.
    function topUp(uint256 jobId, uint64 mins) external nonReentrant {
        address owner = ownerOfJob[jobId];
        if (owner == address(0) || (msg.sender != owner && !hasRole(AGENT_ROLE, msg.sender))) revert NotJobOwner();
        uint256 before = credit.balanceOf(address(this));
        credit.approve(address(escrow), balanceOf[owner]);
        escrow.topUp(jobId, mins);
        credit.approve(address(escrow), 0);
        uint256 cost = before - credit.balanceOf(address(this));
        if (cost > balanceOf[owner]) revert OverLimit();
        balanceOf[owner] -= cost;
        lockedOf[jobId] += cost;
        emit AgentToppedUp(jobId, owner, mins, cost);
    }

    // ---------------------------------------------------------------- anyone

    /// @notice After a job ended, put what it did not use back on its owner's balance. Anyone may call; once per job.
    function collect(uint256 jobId) external nonReentrant {
        _collect(jobId);
    }

    function _collect(uint256 jobId) internal {
        address owner = ownerOfJob[jobId];
        if (owner == address(0)) revert NotJobOwner();
        if (collected[jobId]) revert AlreadyCollected();
        JobEscrow.Job memory j = escrow.getJob(jobId);
        if (j.status == JobEscrow.Status.Open) revert StillOpen();
        collected[jobId] = true;
        // The escrow sent back everything it locked from this vault except what it burned for used minutes.
        uint256 refunded = lockedOf[jobId] - j.ccBurned;
        lockedOf[jobId] = 0;
        balanceOf[owner] += refunded;
        emit Collected(jobId, owner, refunded);
    }
}
