// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {GHBillWhitelist} from "../src/GHBillWhitelist.sol";
import {GHBillFactory} from "../src/GHBillFactory.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Mock USDC deployed only on local anvil
contract MockUSDC is ERC20 {
    constructor() ERC20("USD Coin", "USDC") {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

/**
 * @notice Deployment script for Base mainnet, testnet, or local anvil
 *
 * Usage:
 *   Local anvil:
 *   anvil &
 *   forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
 *
 *   Base Sepolia testnet:
 *   forge script script/Deploy.s.sol --rpc-url base_sepolia --broadcast --verify
 *
 *   Base mainnet:
 *   forge script script/Deploy.s.sol --rpc-url base --broadcast --verify
 *
 * Set environment variables:
 *   PRIVATE_KEY=your_deployer_private_key
 *   ADMIN_ADDRESS=your_multisig_or_admin_address
 */
contract DeployGHBill is Script {

    // Base mainnet USDC address
    address constant BASE_USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    // Base Sepolia testnet USDC (mock — deploy your own for testing)
    address constant BASE_SEPOLIA_USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e;

    function run() external {
        bool isMainnet = block.chainid == 8453;
        bool isAnvil = block.chainid == 31337;
        address usdcAddress;

        vm.startBroadcast();

        // On anvil, use the broadcaster as admin so it already has all roles
        address admin = isAnvil ? msg.sender : vm.envAddress("ADMIN_ADDRESS");

        if (isMainnet) {
            usdcAddress = BASE_USDC;
        } else if (isAnvil) {
            MockUSDC mockUsdc = new MockUSDC();
            mockUsdc.mint(admin, 1_000_000 * 1e6); // 1M USDC for testing
            usdcAddress = address(mockUsdc);
            console.log("MockUSDC deployed:", usdcAddress);
        } else {
            usdcAddress = BASE_SEPOLIA_USDC;
        }

        // 1. Deploy whitelist
        GHBillWhitelist whitelist = new GHBillWhitelist(admin);
        console.log("GHBillWhitelist deployed:", address(whitelist));

        // 2. Deploy factory
        GHBillFactory factory = new GHBillFactory(
            address(whitelist),
            usdcAddress,
            admin
        );
        console.log("GHBillFactory deployed:", address(factory));

        // 3. Deploy all 3 token contracts
        factory.deployAllTokens();

        (
            address ghbill91,
            address ghbill182,
            address ghbill364,
        ) = factory.getContracts();

        console.log("GHBILL-91 deployed:", ghbill91);
        console.log("GHBILL-182 deployed:", ghbill182);
        console.log("GHBILL-364 deployed:", ghbill364);

        vm.stopBroadcast();

        // Summary
        console.log("\n=== DEPLOYMENT SUMMARY ===");
        string memory network = isMainnet ? "Base Mainnet" : isAnvil ? "Local Anvil" : "Base Sepolia";
        console.log("Network:", network);
        console.log("Admin:", admin);
        console.log("USDC:", usdcAddress);
        console.log("Whitelist:", address(whitelist));
        console.log("Factory:", address(factory));
        console.log("GHBILL-91:", ghbill91);
        console.log("GHBILL-182:", ghbill182);
        console.log("GHBILL-364:", ghbill364);
        console.log("==========================\n");
        console.log("Next steps:");
        console.log("1. Grant KYC_ADMIN_ROLE to your backend wallet on GHBillWhitelist");
        console.log("2. Grant ISSUANCE_MANAGER_ROLE to your backend on each GHBillToken");
        console.log("3. Grant SETTLEMENT_ROLE to your settlement wallet on each GHBillToken");
        console.log("4. After BOG auction: call createIssuance() on relevant contract");
    }
}
