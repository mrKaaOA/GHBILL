// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

    /**
     * @title GHBillWhitelist
     * @notice Manages KYC-verified users across all GHBILL token contracts.
     *         Only whitelisted addresses can hold, buy, or redeem GHBILL tokens.
     *         This is a shared contract — all 3 token contracts (91, 182, 364 day)
     *         reference this single whitelist.
     */
    contract GHBillWhitelist is AccessControl, Pausable {

    // ─────────────────────────────────────────────────────────────
    // Roles
    // ─────────────────────────────────────────────────────────────

        /// @notice Can add/remove whitelisted users (your KYC backend)
        bytes32 public constant KYC_ADMIN_ROLE = keccak256("KYC_ADMIN_ROLE");

        /// @notice Can pause/unpause the whitelist (emergency use)
        bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    // ─────────────────────────────────────────────────────────────
    // State
    // ─────────────────────────────────────────────────────────────

    /// @notice address => is KYC verified
    mapping(address => bool) private _whitelisted;

    /// @notice address => KYC tier (1 = basic, 2 = enhanced)
    /// Higher tiers can invest larger amounts
    mapping(address => uint8) private _kycTier;

    /// @notice KYC tier => max investment in USDC (6 decimals)
    mapping(uint8 => uint256) public tierLimits;

    // ─────────────────────────────────────────────────────────────
    // Events
    // ─────────────────────────────────────────────────────────────

    event UserWhitelisted(address indexed user, uint8 tier);
    event UserRemovedFromWhitelist(address indexed user);
    event TierLimitUpdated(uint8 tier, uint256 limit);

    // ─────────────────────────────────────────────────────────────
    // Constructor
    // ─────────────────────────────────────────────────────────────

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(KYC_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);

        // Default tier limits in USDC (6 decimals)
        // Tier 1: Basic KYC — up to 10,000 USDC
        tierLimits[1] = 10_000 * 1e6;
        // Tier 2: Enhanced KYC — up to 100,000 USDC
        tierLimits[2] = 100_000 * 1e6;
    }

    // ─────────────────────────────────────────────────────────────
    // Admin Functions
    // ─────────────────────────────────────────────────────────────

    /**
     * @notice Add a KYC-verified user
     * @param user Wallet address of the verified user
     * @param tier KYC tier (1 = basic, 2 = enhanced)
     */
    function addToWhitelist(
        address user,
        uint8 tier
    ) external onlyRole(KYC_ADMIN_ROLE) whenNotPaused {
        require(user != address(0), "Invalid address");
        require(tier == 1 || tier == 2, "Invalid tier");

        _whitelisted[user] = true;
        _kycTier[user] = tier;

        emit UserWhitelisted(user, tier);
    }

    /**
     * @notice Batch add multiple KYC-verified users
     */
    function batchAddToWhitelist(
        address[] calldata users,
        uint8[] calldata tiers
    ) external onlyRole(KYC_ADMIN_ROLE) whenNotPaused {
        require(users.length == tiers.length, "Array length mismatch");

        for (uint256 i = 0; i < users.length; i++) {
            require(users[i] != address(0), "Invalid address");
            require(tiers[i] == 1 || tiers[i] == 2, "Invalid tier");

            _whitelisted[users[i]] = true;
            _kycTier[users[i]] = tiers[i];

            emit UserWhitelisted(users[i], tiers[i]);
        }
    }

    /**
     * @notice Remove a user from the whitelist (e.g. failed re-KYC)
     */
    function removeFromWhitelist(
        address user
    ) external onlyRole(KYC_ADMIN_ROLE) {
        _whitelisted[user] = false;
        _kycTier[user] = 0;
        emit UserRemovedFromWhitelist(user);
    }

    /**
     * @notice Update investment limit for a KYC tier
     */
    function setTierLimit(
        uint8 tier,
        uint256 limit
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        tierLimits[tier] = limit;
        emit TierLimitUpdated(tier, limit);
    }

    /**
     * @notice Pause whitelist checks (emergency)
     */
    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // ─────────────────────────────────────────────────────────────
    // View Functions
    // ─────────────────────────────────────────────────────────────

    function isWhitelisted(address user) external view returns (bool) {
        return _whitelisted[user];
    }

    function getKycTier(address user) external view returns (uint8) {
        return _kycTier[user];
    }

    function getInvestmentLimit(address user) external view returns (uint256) {
        return tierLimits[_kycTier[user]];
    }
}
