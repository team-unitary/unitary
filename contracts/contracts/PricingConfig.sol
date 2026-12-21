// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title PricingConfig
/// @notice Credit price, GPU listing rates and supplier economics in one place.
contract PricingConfig is AccessControl {
    bytes32 public constant RATE_SETTER_ROLE = keccak256("RATE_SETTER_ROLE");

    struct Listing {
        uint256 ccPerMinute; // 18 decimals
        uint256 nodeId; // 0 = provider GPU, otherwise SupplierRegistry node id
        bool active;
    }

    /// @notice USDG base units (6 decimals) per 1 whole CC. 10_000 = $0.01.
    uint256 public usdgPerCredit = 10_000;
    /// @notice Share of a community job's cost accrued to the supplier, in bps.
    uint16 public supplierShareBps = 8_000;
    /// @notice Extra credits a supplier gets when claiming earnings as CC, in bps.
    uint16 public ccPayoutBonusBps = 1_000;
    /// @notice Hold before supplier earnings can be claimed as USDG.
    uint64 public usdgHoldPeriod = 7 days;

    mapping(bytes32 => Listing) public listings;

    event ListingSet(bytes32 indexed listingId, uint256 ccPerMinute, uint256 nodeId, bool active);
    event EconomicsSet(uint256 usdgPerCredit, uint16 supplierShareBps, uint16 ccPayoutBonusBps, uint64 usdgHoldPeriod);

    error BadValue();

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RATE_SETTER_ROLE, admin);
    }

    function setListing(bytes32 listingId, uint256 ccPerMinute, uint256 nodeId, bool active)
        external
        onlyRole(RATE_SETTER_ROLE)
    {
        if (active && ccPerMinute == 0) revert BadValue();
        listings[listingId] = Listing(ccPerMinute, nodeId, active);
        emit ListingSet(listingId, ccPerMinute, nodeId, active);
    }

    function setEconomics(uint256 _usdgPerCredit, uint16 _supplierShareBps, uint16 _ccPayoutBonusBps, uint64 _hold)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (_usdgPerCredit == 0 || _supplierShareBps > 10_000 || _ccPayoutBonusBps > 5_000) revert BadValue();
        // A hold longer than the chain's age would make every USDG claim revert.
        if (_hold > 365 days) revert BadValue();
        usdgPerCredit = _usdgPerCredit;
        supplierShareBps = _supplierShareBps;
        ccPayoutBonusBps = _ccPayoutBonusBps;
        usdgHoldPeriod = _hold;
        emit EconomicsSet(_usdgPerCredit, _supplierShareBps, _ccPayoutBonusBps, _hold);
    }

    function getListing(bytes32 listingId) external view returns (Listing memory) {
        return listings[listingId];
    }

    /// @notice CC (18 dec) received for a USDG amount (6 dec).
    function creditsForUsdg(uint256 usdgAmount) public view returns (uint256) {
        return (usdgAmount * 1e18) / usdgPerCredit;
    }

    /// @notice USDG (6 dec) value of a CC amount (18 dec), rounded down.
    function usdgForCredits(uint256 ccAmount) public view returns (uint256) {
        return (ccAmount * usdgPerCredit) / 1e18;
    }
}
