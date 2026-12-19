// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ComputeCredit} from "./ComputeCredit.sol";
import {PricingConfig} from "./PricingConfig.sol";

/// @title CreditVault
/// @notice Sells CC for USDG at the fixed price in PricingConfig. USDG goes straight to the treasury.
///         One-way: renters cannot redeem CC back to USDG.
contract CreditVault is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    IERC20 public immutable usdg;
    ComputeCredit public immutable credit;
    PricingConfig public immutable pricing;
    address public treasury;

    /// @notice Smallest purchase, in USDG base units (prevents dust spam).
    uint256 public minPurchase = 1e6; // $1

    event CreditsPurchased(
        address indexed payer, address indexed recipient, uint256 usdgIn, uint256 ccOut, address paymentAsset
    );
    event TreasurySet(address treasury);
    event MinPurchaseSet(uint256 minPurchase);

    error BelowMinimum();
    error ZeroAddress();

    constructor(address admin, IERC20 _usdg, ComputeCredit _credit, PricingConfig _pricing, address _treasury) {
        if (_treasury == address(0)) revert ZeroAddress();
        usdg = _usdg;
        credit = _credit;
        pricing = _pricing;
        treasury = _treasury;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
    }

    function setTreasury(address t) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (t == address(0)) revert ZeroAddress();
        treasury = t;
        emit TreasurySet(t);
    }

    function setMinPurchase(uint256 m) external onlyRole(DEFAULT_ADMIN_ROLE) {
        minPurchase = m;
        emit MinPurchaseSet(m);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    function buyWithUSDG(uint256 usdgAmount) external returns (uint256) {
        return _buy(msg.sender, msg.sender, usdgAmount, address(usdg));
    }

    /// @notice Buy credits for another wallet (gifts, team budgets, agent wallets) or from PaymentRouter.
    function buyFor(address recipient, uint256 usdgAmount) external returns (uint256) {
        return _buy(msg.sender, recipient, usdgAmount, address(usdg));
    }

    /// @notice Used by PaymentRouter so the event records which asset the user really paid with.
    function buyForWithAsset(address recipient, uint256 usdgAmount, address paymentAsset) external returns (uint256) {
        return _buy(msg.sender, recipient, usdgAmount, paymentAsset);
    }

    function quote(uint256 usdgAmount) external view returns (uint256) {
        return pricing.creditsForUsdg(usdgAmount);
    }

    function _buy(address payer, address recipient, uint256 usdgAmount, address asset)
        internal
        whenNotPaused
        nonReentrant
        returns (uint256 ccOut)
    {
        if (recipient == address(0)) revert ZeroAddress();
        if (usdgAmount < minPurchase) revert BelowMinimum();
        usdg.safeTransferFrom(payer, treasury, usdgAmount);
        ccOut = pricing.creditsForUsdg(usdgAmount);
        credit.mint(recipient, ccOut);
        emit CreditsPurchased(payer, recipient, usdgAmount, ccOut, asset);
    }
}
