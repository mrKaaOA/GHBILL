// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {GHBillToken} from "./GHBillToken.sol";
import {GHBillWhitelist} from "./GHBillWhitelist.sol";

/**
 * @title GHBillFactory
 * @notice Deploys and tracks all 3 GHBILL token contracts.
 *         This is your single entry point contract — deploy this once
 *         and it handles deploying the 3 token contracts for you.
 *
 * @dev Deployment order:
 *      1. Deploy GHBillWhitelist
 *      2. Deploy GHBillFactory (pass whitelist + USDC address)
 *      3. Call deployAllTokens() — deploys all 3 GHBILL contracts
 */
contract GHBillFactory is AccessControl {

    bytes32 public constant DEPLOYER_ROLE = keccak256("DEPLOYER_ROLE");

    // ─────────────────────────────────────────────────────────────
    // State
    // ─────────────────────────────────────────────────────────────

    GHBillWhitelist public immutable WHITELIST;
    address public immutable USDC;

    /// @notice The 3 deployed token contracts
    GHBillToken public ghbill91;
    GHBillToken public ghbill182;
    GHBillToken public ghbill364;

    bool public deployed;

    // ─────────────────────────────────────────────────────────────
    // Events
    // ─────────────────────────────────────────────────────────────

    event TokensDeployed(
        address ghbill91,
        address ghbill182,
        address ghbill364
    );

    // ─────────────────────────────────────────────────────────────
    // Constructor
    // ─────────────────────────────────────────────────────────────

    constructor(address _whitelist, address _usdc, address admin) {
        require(_whitelist != address(0), "Invalid whitelist");
        require(_usdc != address(0), "Invalid USDC");
        require(admin != address(0), "Invalid admin");

        WHITELIST = GHBillWhitelist(_whitelist);
        USDC = _usdc;

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(DEPLOYER_ROLE, admin);
    }

    // ─────────────────────────────────────────────────────────────
    // Deployment
    // ─────────────────────────────────────────────────────────────

    /**
     * @notice Deploy all 3 GHBILL token contracts.
     *         Call once after deploying this factory.
     */
    function deployAllTokens() external onlyRole(DEPLOYER_ROLE) {
        require(!deployed, "Already deployed");

        address admin = msg.sender;

        ghbill91 = new GHBillToken(
            "Ghana 91-Day TBill",
            "GHBILL-91",
            91,
            address(WHITELIST),
            USDC,
            admin
        );

        ghbill182 = new GHBillToken(
            "Ghana 182-Day TBill",
            "GHBILL-182",
            182,
            address(WHITELIST),
            USDC,
            admin
        );

        ghbill364 = new GHBillToken(
            "Ghana 364-Day TBill",
            "GHBILL-364",
            364,
            address(WHITELIST),
            USDC,
            admin
        );

        deployed = true;

        emit TokensDeployed(
            address(ghbill91),
            address(ghbill182),
            address(ghbill364)
        );
    }

    // ─────────────────────────────────────────────────────────────
    // Convenience View Functions (for your frontend/backend)
    // ─────────────────────────────────────────────────────────────

    /**
     * @notice Get all deployed contract addresses
     */
    function getContracts() external view returns (
        address _ghbill91,
        address _ghbill182,
        address _ghbill364,
        address _whitelist
    ) {
        return (
            address(ghbill91),
            address(ghbill182),
            address(ghbill364),
            address(WHITELIST)
        );
    }

    /**
     * @notice Get a user's full portfolio across all issuances and maturities
     * @return balances91   Array of token balances per issuance in GHBILL-91
     * @return balances182  Array of token balances per issuance in GHBILL-182
     * @return balances364  Array of token balances per issuance in GHBILL-364
     */
    function getUserPortfolio(address user) external view returns (
        uint256[] memory balances91,
        uint256[] memory balances182,
        uint256[] memory balances364
    ) {
        require(deployed, "Contracts not deployed");

        uint256 count91 = ghbill91.issuanceCount();
        uint256 count182 = ghbill182.issuanceCount();
        uint256 count364 = ghbill364.issuanceCount();

        balances91 = new uint256[](count91);
        balances182 = new uint256[](count182);
        balances364 = new uint256[](count364);

        for (uint256 i = 1; i <= count91; i++) {
            balances91[i - 1] = ghbill91.getUserBalance(user, i);
        }
        for (uint256 i = 1; i <= count182; i++) {
            balances182[i - 1] = ghbill182.getUserBalance(user, i);
        }
        for (uint256 i = 1; i <= count364; i++) {
            balances364[i - 1] = ghbill364.getUserBalance(user, i);
        }
    }
}
