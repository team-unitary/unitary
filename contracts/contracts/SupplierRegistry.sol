// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title SupplierRegistry
/// @notice Community GPU nodes. Anyone can register; the verification oracle (backend) approves
///         nodes after benchmarking and keeps their reputation up to date.
contract SupplierRegistry is AccessControl {
    bytes32 public constant ORACLE_ROLE = keccak256("ORACLE_ROLE");

    enum Status {
        None,
        Pending,
        Active,
        Paused,
        Banned
    }

    struct Node {
        address owner;
        bytes32 specHash; // hash of GPU model / VRAM / driver report
        Status status;
        uint16 reputation; // 0..10_000
        uint64 registeredAt;
    }

    uint256 public nodeCount;
    mapping(uint256 => Node) public nodes;
    /// @notice True while a node is paused by the oracle (failed checks). The owner cannot lift that pause.
    mapping(uint256 => bool) public suspendedByOracle;

    event NodeRegistered(uint256 indexed nodeId, address indexed owner, bytes32 specHash);
    event NodeStatusChanged(uint256 indexed nodeId, Status status);
    event NodeReputationUpdated(uint256 indexed nodeId, uint16 reputation);

    error NotOwner();
    error BadStatus();

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function registerNode(bytes32 specHash) external returns (uint256 nodeId) {
        nodeId = ++nodeCount;
        nodes[nodeId] = Node(msg.sender, specHash, Status.Pending, 0, uint64(block.timestamp));
        emit NodeRegistered(nodeId, msg.sender, specHash);
    }

    /// @notice Owner can pause an active node and resume a node they paused themselves.
    ///         Only the oracle can activate, ban, or lift a pause it set.
    function setPausedByOwner(uint256 nodeId, bool paused) external {
        Node storage n = nodes[nodeId];
        if (n.owner != msg.sender) revert NotOwner();
        if (paused && n.status == Status.Active) n.status = Status.Paused;
        else if (!paused && n.status == Status.Paused && !suspendedByOracle[nodeId]) n.status = Status.Active;
        else revert BadStatus();
        emit NodeStatusChanged(nodeId, n.status);
    }

    function setStatus(uint256 nodeId, Status status) external onlyRole(ORACLE_ROLE) {
        if (nodes[nodeId].owner == address(0) || status == Status.None) revert BadStatus();
        nodes[nodeId].status = status;
        suspendedByOracle[nodeId] = status == Status.Paused;
        emit NodeStatusChanged(nodeId, status);
    }

    function setReputation(uint256 nodeId, uint16 reputation) external onlyRole(ORACLE_ROLE) {
        if (reputation > 10_000) revert BadStatus();
        nodes[nodeId].reputation = reputation;
        emit NodeReputationUpdated(nodeId, reputation);
    }

    function ownerOf(uint256 nodeId) external view returns (address) {
        return nodes[nodeId].owner;
    }

    function isActive(uint256 nodeId) external view returns (bool) {
        return nodes[nodeId].status == Status.Active;
    }
}
