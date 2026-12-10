// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice 仅用于测试网与本地验收的代币（6 位小数，模仿 USDT）。任何人都能铸造，没有价值，不要部署到主网。
contract PqwTestToken is ERC20 {
    constructor() ERC20("PQW Test USD", "tUSD") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice 单次最多铸造 100 万枚，防止误操作造成溢出类问题。
    function mint(address to, uint256 amount) external {
        require(amount <= 1_000_000 * 10 ** 6, "MINT_CAP");
        _mint(to, amount);
    }
}
