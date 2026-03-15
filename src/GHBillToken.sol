// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Pausable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Pausable.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IGHBill} from "./IGHBill.sol";
import {GHBillWhitelist} from "./GHBillWhitelist.sol";

/**
 * @title GHBillToken
 * @notice Tokenized Ghana Government T-Bill for one maturity type (91, 182, or 364 day).
 *
 *         Your company buys tbills from BOG each week, then calls createIssuance()
 *         to list them on-chain. Users buy tokens representing their claim on those
 *         tbills. At maturity your backend calls settleIssuance() and users can redeem
 *         for USDC which Yellowcard converts to GHS/MoMo on the frontend.
 *
 *         Each token = 1 unit of face value (in USDC, 6 decimals).
 *         Price accretes daily from purchase price toward face value.
 *
 * @dev Deploy one instance of this contract per tbill maturity type:
 *      - GHBillToken("Ghana 91-Day TBill",  "GHBILL-91",  91,  whitelist, usdc)
 *      - GHBillToken("Ghana 182-Day TBill", "GHBILL-182", 182, whitelist, usdc)
 *      - GHBillToken("Ghana 364-Day TBill", "GHBILL-364", 364, whitelist, usdc)
 */
contract GHBillToken is
    ERC20,
    ERC20Pausable,
    ERC20Burnable,
    AccessControl,
    ReentrancyGuard,
    IGHBill
{
    using SafeERC20 for IERC20;

    // ─────────────────────────────────────────────────────────────
    // Roles
    // ─────────────────────────────────────────────────────────────

    /// @notice Can create new issuances after BOG auction
    bytes32 public constant ISSUANCE_MANAGER_ROLE = keccak256("ISSUANCE_MANAGER_ROLE");

    /// @notice Can settle matured issuances and deposit USDC for redemptions
    bytes32 public constant SETTLEMENT_ROLE = keccak256("SETTLEMENT_ROLE");

    /// @notice Can pause the contract
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    // ─────────────────────────────────────────────────────────────
    // Constants
    // ─────────────────────────────────────────────────────────────

    /// @notice Basis points denominator (10000 = 100%)
    uint256 public constant BPS = 10_000;

    /// @notice Days in a year for yield calculation (BOG uses 364)
    uint256 public constant DAYS_IN_YEAR = 364;

    /// @notice Early redemption penalty in basis points (default 200 = 2%)
    uint256 public earlyRedemptionPenaltyBps = 200;

    /// @notice Platform spread in basis points charged on purchase (default 50 = 0.5%)
    uint256 public platformSpreadBps = 50;

    /// @notice Scaling factor matching decimals() = 6 (Lamport units per whole token)
    uint256 public constant TOKEN_SCALE = 1e6;

    // ─────────────────────────────────────────────────────────────
    // Immutables
    // ─────────────────────────────────────────────────────────────

    /// @notice Maturity duration in days (91, 182, or 364)
    uint256 public immutable MATURITY_DAYS;

    /// @notice USDC token contract on Base
    IERC20 public immutable USDC;

    /// @notice Shared KYC whitelist contract
    GHBillWhitelist public immutable WHITELIST;

    // ─────────────────────────────────────────────────────────────
    // State
    // ─────────────────────────────────────────────────────────────

    /// @notice Issuance counter
    uint256 public issuanceCount;

    /// @notice issuanceId => Issuance data
    mapping(uint256 => Issuance) private _issuances;

    /// @notice issuanceId => user => token balance in this issuance
    mapping(uint256 => mapping(address => uint256)) private _issuanceBalances;

    /// @notice issuanceId => user => average purchase price (USDC per token, 6 decimals)
    mapping(uint256 => mapping(address => uint256)) private _purchasePrices;

    /// @notice issuanceId => total USDC deposited for redemption settlement
    mapping(uint256 => uint256) private _settlementPool;

    /// @notice issuanceId => is fully settled (ready for redemption)
    mapping(uint256 => bool) public isSettled;

    /// @notice user => issuanceId => total USDC invested (for tier limit enforcement)
    mapping(address => mapping(uint256 => uint256)) public userInvestment;

    /// @notice user => total active USDC invested across all issuances
    mapping(address => uint256) public totalUserInvestment;

    // ─────────────────────────────────────────────────────────────
    // Constructor
    // ─────────────────────────────────────────────────────────────

    constructor(
        string memory name,
        string memory symbol,
        uint256 _maturityDays,
        address _whitelist,
        address _usdc,
        address admin
    ) ERC20(name, symbol) {
        require(_maturityDays == 91 || _maturityDays == 182 || _maturityDays == 364, "Invalid maturity");
        require(_whitelist != address(0), "Invalid whitelist");
        require(_usdc != address(0), "Invalid USDC");
        require(admin != address(0), "Invalid admin");

        MATURITY_DAYS = _maturityDays;
        WHITELIST = GHBillWhitelist(_whitelist);
        USDC = IERC20(_usdc);

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ISSUANCE_MANAGER_ROLE, admin);
        _grantRole(SETTLEMENT_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
    }

    // ─────────────────────────────────────────────────────────────
    // Modifiers
    // ─────────────────────────────────────────────────────────────

    modifier onlyWhitelisted(address user) {
        _onlyWhitelisted(user);
        _;
    }

    function _onlyWhitelisted(address user) internal view {
        require(WHITELIST.isWhitelisted(user), "User not KYC verified");
    }

    modifier issuanceExists(uint256 issuanceId) {
        _issuanceExists(issuanceId);
        _;
    }

    function _issuanceExists(uint256 issuanceId) internal view {
        require(issuanceId > 0 && issuanceId <= issuanceCount, "Issuance does not exist");
    }

    // ─────────────────────────────────────────────────────────────
    // ERC20 Overrides — Decimals
    // ─────────────────────────────────────────────────────────────

    /// @notice Match USDC's 6 decimals so 1 GHBILL = 1 USDC = 1_000_000 units internally
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    // ─────────────────────────────────────────────────────────────
    // Issuance Management (called by your backend after BOG auction)
    // ─────────────────────────────────────────────────────────────

    /**
     * @notice Create a new weekly issuance after buying tbills from BOG.
     *         Call this once per week after the BOG auction result is known.
     *
     * @param ratePerAnnum Annual yield in basis points (e.g. 2550 = 25.50%)
     * @param maturityDate Unix timestamp when this tbill matures
     * @param faceValue USDC amount per token at maturity (6 decimals, e.g. 1e6 = 1 USDC)
     * @param totalTokenSupply Total tokens available (= total face value you bought / faceValue)
     */
    function createIssuance(
        uint256 ratePerAnnum,
        uint256 maturityDate,
        uint256 faceValue,
        uint256 totalTokenSupply
    )
        external
        onlyRole(ISSUANCE_MANAGER_ROLE)
        whenNotPaused
        returns (uint256 issuanceId)
    {
        require(ratePerAnnum > 0 && ratePerAnnum < 10_000, "Invalid rate");
        require(maturityDate > block.timestamp, "Maturity must be in future");
        require(faceValue > 0, "Invalid face value");
        require(totalTokenSupply > 0, "Invalid supply");

        // Verify maturity date aligns with this contract's maturity type
        uint256 expectedMaturity = block.timestamp + (MATURITY_DAYS * 1 days);
        // Allow ±3 days tolerance for weekends/holidays
        require(
            maturityDate >= expectedMaturity - 3 days &&
            maturityDate <= expectedMaturity + 3 days,
            "Maturity date does not match contract type"
        );

        issuanceCount++;
        issuanceId = issuanceCount;

        _issuances[issuanceId] = Issuance({
            id: issuanceId,
            ratePerAnnum: ratePerAnnum,
            maturityDate: maturityDate,
            issuanceDate: block.timestamp,
            faceValue: faceValue,
            totalSupply: totalTokenSupply,
            sold: 0,
            active: true
        });

        emit IssuanceCreated(
            issuanceId,
            ratePerAnnum,
            maturityDate,
            faceValue,
            totalTokenSupply
        );
    }

    /**
     * @notice Deactivate an issuance (stop new purchases, e.g. fully sold out)
     */
    function deactivateIssuance(
        uint256 issuanceId
    ) external onlyRole(ISSUANCE_MANAGER_ROLE) issuanceExists(issuanceId) {
        _issuances[issuanceId].active = false;
        emit IssuanceDeactivated(issuanceId);
    }

    /**
     * @notice Deposit USDC to settle a matured issuance.
     *         Your backend calls this after receiving tbill proceeds from broker/dealer.
     *         USDC amount should equal: totalSold tokens × faceValue
     *
     * @param issuanceId The issuance to settle
     * @param usdcAmount Total USDC to deposit for redemptions
     */
    function settleIssuance(
        uint256 issuanceId,
        uint256 usdcAmount
    )
        external
        onlyRole(SETTLEMENT_ROLE)
        issuanceExists(issuanceId)
        nonReentrant
    {
        Issuance storage iss = _issuances[issuanceId];
        require(block.timestamp >= iss.maturityDate, "Not yet matured");
        require(!isSettled[issuanceId], "Already settled");
        require(usdcAmount > 0, "Invalid amount");

        // Expected settlement = sold tokens × face value (divide by TOKEN_SCALE: both are 6-decimal)
        uint256 expectedSettlement = iss.sold * iss.faceValue / TOKEN_SCALE;
        require(usdcAmount >= expectedSettlement, "Insufficient settlement amount");

        USDC.safeTransferFrom(msg.sender, address(this), usdcAmount);
        _settlementPool[issuanceId] += usdcAmount;
        isSettled[issuanceId] = true;
        iss.active = false;
    }

    // ─────────────────────────────────────────────────────────────
    // User Functions
    // ─────────────────────────────────────────────────────────────

    /**
     * @notice Buy tokens from an active issuance.
     *         Price is calculated based on days remaining to maturity.
     *         User pays USDC, receives GHBILL tokens representing their tbill holding.
     *
     * @param issuanceId The issuance to buy from
     * @param tokenAmount Number of tokens to purchase (each = 1 face value unit)
     */
    function buy(
        uint256 issuanceId,
        uint256 tokenAmount
    )
        external
        override
        onlyWhitelisted(msg.sender)
        issuanceExists(issuanceId)
        nonReentrant
        whenNotPaused
    {
        Issuance storage iss = _issuances[issuanceId];
        require(iss.active, "Issuance not active");
        require(block.timestamp < iss.maturityDate, "Issuance has matured");
        require(tokenAmount > 0, "Invalid amount");
        require(iss.sold + tokenAmount <= iss.totalSupply, "Exceeds available supply");

        // Calculate current price per token (accreted value + platform spread)
        // Divide by TOKEN_SCALE: price is USDC-per-whole-token, tokenAmount is in Lamport units
        uint256 price = currentPrice(issuanceId);
        uint256 totalCost = price * tokenAmount / TOKEN_SCALE;

        // Enforce KYC tier investment limits
        uint256 investmentLimit = WHITELIST.getInvestmentLimit(msg.sender);
        require(
            totalUserInvestment[msg.sender] + totalCost <= investmentLimit,
            "Exceeds investment limit for KYC tier"
        );

        // Transfer USDC from user to contract
        USDC.safeTransferFrom(msg.sender, address(this), totalCost);

        // Update state
        iss.sold += tokenAmount;
        _issuanceBalances[issuanceId][msg.sender] += tokenAmount;
        userInvestment[msg.sender][issuanceId] += totalCost;
        totalUserInvestment[msg.sender] += totalCost;

        // Track weighted average purchase price for early redemption calculations
        uint256 existingBalance = _issuanceBalances[issuanceId][msg.sender] - tokenAmount;
        if (existingBalance == 0) {
            _purchasePrices[issuanceId][msg.sender] = price;
        } else {
            // Weighted average
            uint256 existingCost = _purchasePrices[issuanceId][msg.sender] * existingBalance;
            _purchasePrices[issuanceId][msg.sender] =
                (existingCost + (price * tokenAmount)) /
                _issuanceBalances[issuanceId][msg.sender];
        }

        // Mint ERC20 tokens to user
        _mint(msg.sender, tokenAmount);

        emit TokensPurchased(issuanceId, msg.sender, tokenAmount, totalCost);
    }

    /**
     * @notice Redeem tokens at maturity for full face value in USDC.
     *         Only callable after the issuance has been settled by your backend.
     *
     * @param issuanceId The issuance to redeem from
     */
    function redeem(
        uint256 issuanceId
    )
        external
        override
        onlyWhitelisted(msg.sender)
        issuanceExists(issuanceId)
        nonReentrant
        whenNotPaused
    {
        require(isSettled[issuanceId], "Issuance not yet settled");

        uint256 userBalance = _issuanceBalances[issuanceId][msg.sender];
        require(userBalance > 0, "No balance in this issuance");

        Issuance storage iss = _issuances[issuanceId];
        // Divide by TOKEN_SCALE: userBalance is Lamport units, faceValue is USDC units
        uint256 proceeds = userBalance * iss.faceValue / TOKEN_SCALE;

        require(
            _settlementPool[issuanceId] >= proceeds,
            "Insufficient settlement pool"
        );

        // Update state before transfer (reentrancy protection)
        _issuanceBalances[issuanceId][msg.sender] = 0;
        _settlementPool[issuanceId] -= proceeds;
        totalUserInvestment[msg.sender] -= userInvestment[msg.sender][issuanceId];
        userInvestment[msg.sender][issuanceId] = 0;

        // Burn tokens
        _burn(msg.sender, userBalance);

        // Send USDC to user (Yellowcard converts to GHS on frontend)
        USDC.safeTransfer(msg.sender, proceeds);

        emit TokensRedeemed(issuanceId, msg.sender, userBalance, proceeds);
    }

    /**
     * @notice Request early redemption before maturity.
     *         User receives current accreted value minus early redemption penalty.
     *         Your backend must have deposited sufficient USDC in the early redemption pool.
     *
     * @param issuanceId The issuance to exit early from
     */
    function requestEarlyRedemption(
        uint256 issuanceId
    )
        external
        override
        onlyWhitelisted(msg.sender)
        issuanceExists(issuanceId)
        nonReentrant
        whenNotPaused
    {
        Issuance storage iss = _issuances[issuanceId];
        require(!isSettled[issuanceId], "Use redeem() after maturity");
        require(block.timestamp < iss.maturityDate, "Use redeem() after maturity");

        uint256 userBalance = _issuanceBalances[issuanceId][msg.sender];
        require(userBalance > 0, "No balance in this issuance");

        // Calculate current accreted value
        // Divide by TOKEN_SCALE: price is USDC-per-whole-token, userBalance is Lamport units
        uint256 accretedValue = currentPrice(issuanceId) * userBalance / TOKEN_SCALE;

        // Apply early redemption penalty
        uint256 penalty = (accretedValue * earlyRedemptionPenaltyBps) / BPS;
        uint256 netProceeds = accretedValue - penalty;

        // Contract must have enough USDC (your platform pre-funds this)
        require(
            USDC.balanceOf(address(this)) >= netProceeds,
            "Insufficient liquidity for early redemption"
        );

        // Update state before transfer
        _issuanceBalances[issuanceId][msg.sender] = 0;
        totalUserInvestment[msg.sender] -= userInvestment[msg.sender][issuanceId];
        userInvestment[msg.sender][issuanceId] = 0;

        // Add tokens back to available supply (you can resell them)
        iss.sold -= userBalance;

        // Burn tokens
        _burn(msg.sender, userBalance);

        // Send net USDC to user
        USDC.safeTransfer(msg.sender, netProceeds);

        emit EarlyRedemptionRequested(issuanceId, msg.sender, userBalance, penalty);
    }

    // ─────────────────────────────────────────────────────────────
    // Pricing
    // ─────────────────────────────────────────────────────────────

    /**
     * @notice Calculate current price per token for an issuance.
     *         Uses standard discount formula:
     *         Price = FaceValue / (1 + (rate × daysRemaining / 364))
     *         Plus platform spread.
     *
     * @param issuanceId The issuance to price
     * @return price Current price in USDC (6 decimals) per token
     */
    function currentPrice(
        uint256 issuanceId
    )
        public
        view
        override
        issuanceExists(issuanceId)
        returns (uint256 price)
    {
        Issuance storage iss = _issuances[issuanceId];

        if (block.timestamp >= iss.maturityDate) {
            return iss.faceValue;
        }

        uint256 daysRemaining = (iss.maturityDate - block.timestamp) / 1 days;
        if (daysRemaining == 0) return iss.faceValue;

        // Discount formula: Price = FaceValue / (1 + rate * days / 364)
        // Using fixed point math to avoid decimals
        // Multiply numerator by 1e18 for precision
        uint256 numerator = iss.faceValue * BPS * DAYS_IN_YEAR * 1e6;
        uint256 denominator = (BPS * DAYS_IN_YEAR) + (iss.ratePerAnnum * daysRemaining);
        uint256 discountedPrice = numerator / (denominator * 1e6);

        // Add platform spread on top
        uint256 spread = (discountedPrice * platformSpreadBps) / BPS;
        price = discountedPrice + spread;

        // Price can never exceed face value
        if (price > iss.faceValue) price = iss.faceValue;
    }

    // ─────────────────────────────────────────────────────────────
    // Admin Configuration
    // ─────────────────────────────────────────────────────────────

    function setEarlyRedemptionPenalty(
        uint256 penaltyBps
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(penaltyBps <= 1000, "Penalty cannot exceed 10%");
        earlyRedemptionPenaltyBps = penaltyBps;
    }

    function setPlatformSpread(
        uint256 spreadBps
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(spreadBps <= 500, "Spread cannot exceed 5%");
        platformSpreadBps = spreadBps;
    }

    /**
     * @notice Withdraw platform revenue (spread collected on purchases)
     */
    function withdrawRevenue(
        address to,
        uint256 amount
    ) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        require(to != address(0), "Invalid address");
        USDC.safeTransfer(to, amount);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // ─────────────────────────────────────────────────────────────
    // View Functions
    // ─────────────────────────────────────────────────────────────

    function getIssuance(
        uint256 issuanceId
    ) external view override issuanceExists(issuanceId) returns (Issuance memory) {
        return _issuances[issuanceId];
    }

    function getUserBalance(
        address user,
        uint256 issuanceId
    ) external view override returns (uint256) {
        return _issuanceBalances[issuanceId][user];
    }

    function getSettlementPool(uint256 issuanceId) external view returns (uint256) {
        return _settlementPool[issuanceId];
    }

    function getUserPurchasePrice(
        address user,
        uint256 issuanceId
    ) external view returns (uint256) {
        return _purchasePrices[issuanceId][user];
    }

    /**
     * @notice Get all active issuances for frontend display
     */
    function getActiveIssuances() external view returns (Issuance[] memory) {
        uint256 activeCount = 0;
        for (uint256 i = 1; i <= issuanceCount; i++) {
            if (_issuances[i].active) activeCount++;
        }

        Issuance[] memory active = new Issuance[](activeCount);
        uint256 index = 0;
        for (uint256 i = 1; i <= issuanceCount; i++) {
            if (_issuances[i].active) {
                active[index] = _issuances[i];
                index++;
            }
        }
        return active;
    }

    // ─────────────────────────────────────────────────────────────
    // ERC20 Overrides — Enforce Transfer Restrictions
    // ─────────────────────────────────────────────────────────────

    /**
     * @notice Restrict token transfers to whitelisted addresses only.
     *         This prevents users trading tbill tokens on secondary markets
     *         outside your platform — important for securities compliance.
     */
    function _update(
        address from,
        address to,
        uint256 amount
    ) internal override(ERC20, ERC20Pausable) {
        // Allow minting (from = 0) and burning (to = 0) freely
        if (from != address(0) && to != address(0)) {
            require(
                WHITELIST.isWhitelisted(to),
                "Recipient not KYC verified"
            );
        }
        super._update(from, to, amount);
    }
}
