// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CreditVault} from "./CreditVault.sol";

/// @title PaymentRouter
/// @notice Pay with an allowlisted token (e.g. a stock token): swap to USDG through an allowlisted
///         DEX/aggregator and mint credits, all in one transaction. The platform never holds the token:
///         anything the swap does not use is returned to the payer.
contract PaymentRouter is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    IERC20 public immutable usdg;
    CreditVault public immutable vault;

    mapping(address => bool) public allowedToken;
    mapping(address => bool) public allowedSwapTarget;

    event TokenAllowed(address indexed token, bool allowed);
    event SwapTargetAllowed(address indexed target, bool allowed);
    event TokenPayment(
        address indexed payer, address indexed recipient, address indexed token, uint256 amountIn, uint256 usdgOut
    );

    error TokenNotAllowed();
    error TargetNotAllowed();
    error SwapFailed(bytes reason);
    error Slippage(uint256 got, uint256 min);
    error QuoteExpired();
    error EthRefundFailed();

    /// @dev Pseudo-address for native ETH in `allowedToken` and in events.
    address public constant ETH = address(0);

    constructor(address admin, IERC20 _usdg, CreditVault _vault) {
        usdg = _usdg;
        vault = _vault;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
    }

    function setToken(address token, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        allowedToken[token] = allowed;
        emit TokenAllowed(token, allowed);
    }

    function setSwapTarget(address target, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        allowedSwapTarget[target] = allowed;
        emit SwapTargetAllowed(target, allowed);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    /// @param token      token the user pays with
    /// @param amountIn   amount of `token` pulled from the user
    /// @param minUsdgOut minimum USDG the swap must produce (slippage guard)
    /// @param target     allowlisted swap contract
    /// @param swapData   calldata for `target`; it must send the USDG output to this contract
    /// @param recipient  wallet that receives the credits
    /// @param deadline   the quote the user reviewed is only valid until this time
    function buyWithToken(
        address token,
        uint256 amountIn,
        uint256 minUsdgOut,
        address target,
        bytes calldata swapData,
        address recipient,
        uint256 deadline
    ) external whenNotPaused nonReentrant returns (uint256 ccOut) {
        if (block.timestamp > deadline) revert QuoteExpired();
        if (token == ETH || !allowedToken[token]) revert TokenNotAllowed();
        if (!allowedSwapTarget[target]) revert TargetNotAllowed();

        IERC20 tIn = IERC20(token);
        uint256 tokenBefore = tIn.balanceOf(address(this));
        uint256 usdgBefore = usdg.balanceOf(address(this));

        tIn.safeTransferFrom(msg.sender, address(this), amountIn);
        tIn.forceApprove(target, amountIn);
        (bool ok, bytes memory ret) = target.call(swapData);
        if (!ok) revert SwapFailed(ret);
        tIn.forceApprove(target, 0);

        uint256 usdgOut = usdg.balanceOf(address(this)) - usdgBefore;
        if (usdgOut < minUsdgOut) revert Slippage(usdgOut, minUsdgOut);

        // Return any unused input token.
        uint256 leftover = tIn.balanceOf(address(this)) - tokenBefore;
        if (leftover > 0) tIn.safeTransfer(msg.sender, leftover);

        usdg.forceApprove(address(vault), usdgOut);
        ccOut = vault.buyForWithAsset(recipient, usdgOut, token);
        emit TokenPayment(msg.sender, recipient, token, amountIn - leftover, usdgOut);
    }

    /// @notice Pay with native ETH: `msg.value` is swapped to USDG and credits are minted, in one transaction.
    function buyWithETH(uint256 minUsdgOut, address target, bytes calldata swapData, address recipient, uint256 deadline)
        external
        payable
        whenNotPaused
        nonReentrant
        returns (uint256 ccOut)
    {
        if (block.timestamp > deadline) revert QuoteExpired();
        if (!allowedToken[ETH]) revert TokenNotAllowed();
        if (!allowedSwapTarget[target]) revert TargetNotAllowed();

        uint256 ethBefore = address(this).balance - msg.value;
        uint256 usdgBefore = usdg.balanceOf(address(this));
        (bool ok, bytes memory ret) = target.call{value: msg.value}(swapData);
        if (!ok) revert SwapFailed(ret);

        uint256 usdgOut = usdg.balanceOf(address(this)) - usdgBefore;
        if (usdgOut < minUsdgOut) revert Slippage(usdgOut, minUsdgOut);

        uint256 leftover = address(this).balance - ethBefore;
        if (leftover > 0) {
            (bool sent,) = msg.sender.call{value: leftover}("");
            if (!sent) revert EthRefundFailed();
        }

        usdg.forceApprove(address(vault), usdgOut);
        ccOut = vault.buyForWithAsset(recipient, usdgOut, ETH);
        emit TokenPayment(msg.sender, recipient, ETH, msg.value - leftover, usdgOut);
    }

    /// @dev Only swap targets may send ETH back (unused input refunds).
    receive() external payable {
        if (!allowedSwapTarget[msg.sender]) revert TargetNotAllowed();
    }
}
