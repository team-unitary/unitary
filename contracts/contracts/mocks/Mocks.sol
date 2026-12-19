// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Dev/testnet stand-in for USDG (6 decimals) and for stock tokens (18 decimals). Anyone can mint.
contract MockToken is ERC20 {
    uint8 private immutable _dec;

    constructor(string memory name_, string memory symbol_, uint8 decimals_) ERC20(name_, symbol_) {
        _dec = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return _dec;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @notice Dev/testnet stand-in for WETH9.
contract MockWETH is ERC20 {
    constructor() ERC20("Wrapped Ether", "WETH") {}

    function deposit() external payable {
        _mint(msg.sender, msg.value);
    }
}

/**
 * @notice Dev/testnet stand-in for Uniswap v3 on Robinhood Chain. It exposes the exact function
 *         signatures of SwapRouter02.exactInputSingle and QuoterV2.quoteExactInputSingle, so the
 *         backend and contracts use the same code path as mainnet. Prices are set by `priceSetter`
 *         (the backend mirrors live mainnet prices into it). Must be pre-funded with USDG.
 */
contract MockUniswapV3 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    struct QuoteExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint24 fee;
        uint160 sqrtPriceLimitX96;
    }

    IERC20 public immutable usdg;
    address public immutable WETH9;
    address public priceSetter;
    /// USDG base units per 1e18 of tokenIn, before the pool fee.
    mapping(address => uint256) public usdgPerToken;

    error NoPrice();
    error TooLittleReceived();

    constructor(IERC20 _usdg, address weth, address _priceSetter) {
        usdg = _usdg;
        WETH9 = weth;
        priceSetter = _priceSetter;
    }

    function setPrice(address token, uint256 price) external {
        require(msg.sender == priceSetter, "not price setter");
        usdgPerToken[token] = price;
    }

    function setPriceSetter(address who) external {
        require(msg.sender == priceSetter, "not price setter");
        priceSetter = who;
    }

    function _out(address tokenIn, address tokenOut, uint256 amountIn, uint24 fee) internal view returns (uint256) {
        if (tokenOut != address(usdg) || usdgPerToken[tokenIn] == 0) revert NoPrice();
        return (amountIn * usdgPerToken[tokenIn] / 1e18) * (1_000_000 - fee) / 1_000_000;
    }

    function exactInputSingle(ExactInputSingleParams calldata p) external payable returns (uint256 amountOut) {
        amountOut = _out(p.tokenIn, p.tokenOut, p.amountIn, p.fee);
        if (amountOut < p.amountOutMinimum) revert TooLittleReceived();
        if (msg.value > 0) {
            require(p.tokenIn == WETH9 && msg.value == p.amountIn, "bad eth");
        } else {
            IERC20(p.tokenIn).transferFrom(msg.sender, address(this), p.amountIn);
        }
        usdg.transfer(p.recipient, amountOut);
    }

    /// @dev Not `view`, like the real QuoterV2; call it with eth_call.
    function quoteExactInputSingle(QuoteExactInputSingleParams calldata p)
        external
        view
        returns (uint256 amountOut, uint160, uint32, uint256)
    {
        return (_out(p.tokenIn, p.tokenOut, p.amountIn, p.fee), 0, 0, 0);
    }
}
