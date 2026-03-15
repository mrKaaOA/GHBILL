// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test, console} from "forge-std/Test.sol";
import {GHBillWhitelist} from "../src/GHBillWhitelist.sol";
import {GHBillToken} from "../src/GHBillToken.sol";
import {GHBillFactory} from "../src/GHBillFactory.sol";
import {IGHBill} from "../src/IGHBill.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Mock USDC for testing
contract MockUSDC is ERC20 {
    constructor() ERC20("USD Coin", "USDC") {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

contract GHBillTest is Test {

    GHBillWhitelist whitelist;
    GHBillFactory factory;
    GHBillToken ghbill91;
    MockUSDC usdc;

    address admin          = address(0x1);
    address user1          = address(0x2);
    address user2          = address(0x3);
    address unverifiedUser = address(0x4);
    address settlement     = address(0x5);

    uint256 constant FACE_VALUE   = 1e6;             // 1.000000 USDC per token
    uint256 constant RATE         = 2550;            // 25.50% per annum
    uint256 constant TOTAL_SUPPLY = 100_000 * 1e6;  // 100,000 GHBILL (Lamport units)
    uint256 constant SCALE        = 1e6;             // Lamport units per whole token

    function setUp() public {
        vm.startPrank(admin);

        usdc      = new MockUSDC();
        whitelist = new GHBillWhitelist(admin);
        factory   = new GHBillFactory(address(whitelist), address(usdc), admin);
        factory.deployAllTokens();

        (address a91,,,) = factory.getContracts();
        ghbill91 = GHBillToken(a91);

        // Fix 1: grant SETTLEMENT_ROLE to the settlement wallet
        ghbill91.grantRole(ghbill91.SETTLEMENT_ROLE(), settlement);

        // Whitelist test users
        whitelist.addToWhitelist(user1, 2);       // Enhanced KYC — 100,000 USDC limit
        whitelist.addToWhitelist(user2, 1);       // Basic KYC   —  10,000 USDC limit
        whitelist.addToWhitelist(settlement, 2);

        // Fund users with USDC
        usdc.mint(user1,      100_000 * 1e6);
        usdc.mint(user2,      100_000 * 1e6);
        usdc.mint(settlement, 1_000_000 * 1e6);

        vm.stopPrank();
    }

    // ─────────────────────────────────────────────────────────────
    // Issuance Tests
    // ─────────────────────────────────────────────────────────────

    function test_CreateIssuance() public {
        vm.startPrank(admin);

        uint256 maturity = block.timestamp + 91 days;
        uint256 id = ghbill91.createIssuance(RATE, maturity, FACE_VALUE, TOTAL_SUPPLY);

        assertEq(id, 1);

        IGHBill.Issuance memory iss = ghbill91.getIssuance(1);
        assertEq(iss.ratePerAnnum, RATE);
        assertEq(iss.maturityDate, maturity);
        assertEq(iss.faceValue, FACE_VALUE);
        assertEq(iss.totalSupply, TOTAL_SUPPLY);
        assertEq(iss.sold, 0);
        assertTrue(iss.active);

        vm.stopPrank();
    }

    function test_CreateIssuance_WrongMaturity_Reverts() public {
        vm.startPrank(admin);
        uint256 wrongMaturity = block.timestamp + 182 days;
        vm.expectRevert("Maturity date does not match contract type");
        ghbill91.createIssuance(RATE, wrongMaturity, FACE_VALUE, TOTAL_SUPPLY);
        vm.stopPrank();
    }

    // ─────────────────────────────────────────────────────────────
    // Pricing Tests
    // ─────────────────────────────────────────────────────────────

    function test_CurrentPrice_AtIssuance() public {
        vm.startPrank(admin);
        uint256 maturity = block.timestamp + 91 days;
        ghbill91.createIssuance(RATE, maturity, FACE_VALUE, TOTAL_SUPPLY);
        vm.stopPrank();

        uint256 price = ghbill91.currentPrice(1);

        // Price = 1e6 / (1 + 0.255 * 91/364) ≈ 0.939 USDC, +0.5% spread ≈ 0.944 USDC
        assertTrue(price < FACE_VALUE);
        assertTrue(price > 0.93e6);
        console.log("Price at issuance:", price);
    }

    function test_CurrentPrice_AtMaturity() public {
        vm.startPrank(admin);
        uint256 maturity = block.timestamp + 91 days;
        ghbill91.createIssuance(RATE, maturity, FACE_VALUE, TOTAL_SUPPLY);
        vm.stopPrank();

        vm.warp(block.timestamp + 91 days);

        uint256 price = ghbill91.currentPrice(1);
        assertEq(price, FACE_VALUE);
    }

    function test_PriceAccretes_Over_Time() public {
        vm.startPrank(admin);
        uint256 maturity = block.timestamp + 91 days;
        ghbill91.createIssuance(RATE, maturity, FACE_VALUE, TOTAL_SUPPLY);
        vm.stopPrank();

        uint256 priceDay0 = ghbill91.currentPrice(1);
        vm.warp(block.timestamp + 30 days);
        uint256 priceDay30 = ghbill91.currentPrice(1);
        vm.warp(block.timestamp + 30 days);
        uint256 priceDay60 = ghbill91.currentPrice(1);

        assertTrue(priceDay0 < priceDay30);
        assertTrue(priceDay30 < priceDay60);
        assertTrue(priceDay60 < FACE_VALUE);

        console.log("Price day 0:", priceDay0);
        console.log("Price day 30:", priceDay30);
        console.log("Price day 60:", priceDay60);
        console.log("Face value:", FACE_VALUE);
    }

    // ─────────────────────────────────────────────────────────────
    // Buy Tests
    // ─────────────────────────────────────────────────────────────

    function test_Buy_Success() public {
        vm.prank(admin);
        ghbill91.createIssuance(RATE, block.timestamp + 91 days, FACE_VALUE, TOTAL_SUPPLY);

        // Fix 2: tokensToBuy in Lamport units; cost divided by SCALE
        uint256 tokensToBuy = 1000 * SCALE;  // 1,000 GHBILL
        uint256 price = ghbill91.currentPrice(1);
        uint256 cost = price * tokensToBuy / SCALE;

        vm.startPrank(user1);
        usdc.approve(address(ghbill91), cost);
        ghbill91.buy(1, tokensToBuy);
        vm.stopPrank();

        assertEq(ghbill91.getUserBalance(user1, 1), tokensToBuy);
        assertEq(ghbill91.balanceOf(user1), tokensToBuy);
        assertEq(ghbill91.getIssuance(1).sold, tokensToBuy);
    }

    function test_Buy_UnverifiedUser_Reverts() public {
        vm.prank(admin);
        ghbill91.createIssuance(RATE, block.timestamp + 91 days, FACE_VALUE, TOTAL_SUPPLY);

        vm.startPrank(unverifiedUser);
        usdc.approve(address(ghbill91), 1000 * 1e6);
        vm.expectRevert("User not KYC verified");
        ghbill91.buy(1, 100 * SCALE);
        vm.stopPrank();
    }

    function test_Buy_ExceedsTierLimit_Reverts() public {
        vm.prank(admin);
        ghbill91.createIssuance(RATE, block.timestamp + 91 days, FACE_VALUE, TOTAL_SUPPLY);

        // user2: basic KYC = 10,000 USDC limit
        // 20,000 GHBILL × ~0.944 USDC = ~18,880 USDC > 10,000 limit
        uint256 tokensToBuy = 20_000 * SCALE;
        uint256 price = ghbill91.currentPrice(1);
        uint256 cost = price * tokensToBuy / SCALE;

        vm.startPrank(user2);
        usdc.approve(address(ghbill91), cost);
        vm.expectRevert("Exceeds investment limit for KYC tier");
        ghbill91.buy(1, tokensToBuy);
        vm.stopPrank();
    }

    // ─────────────────────────────────────────────────────────────
    // Redemption Tests
    // ─────────────────────────────────────────────────────────────

    function test_Redeem_AtMaturity_Success() public {
        vm.prank(admin);
        uint256 maturity = block.timestamp + 91 days;
        ghbill91.createIssuance(RATE, maturity, FACE_VALUE, TOTAL_SUPPLY);

        uint256 tokensToBuy = 1000 * SCALE;  // 1,000 GHBILL
        uint256 price = ghbill91.currentPrice(1);
        uint256 cost = price * tokensToBuy / SCALE;

        vm.startPrank(user1);
        usdc.approve(address(ghbill91), cost);
        ghbill91.buy(1, tokensToBuy);
        vm.stopPrank();

        vm.warp(maturity);

        // settlementAmount = 1,000 GHBILL × 1.00 USDC = 1,000 USDC
        uint256 settlementAmount = tokensToBuy * FACE_VALUE / SCALE;
        vm.startPrank(settlement);
        usdc.approve(address(ghbill91), settlementAmount);
        ghbill91.settleIssuance(1, settlementAmount);
        vm.stopPrank();

        uint256 usdcBefore = usdc.balanceOf(user1);
        vm.prank(user1);
        ghbill91.redeem(1);

        uint256 usdcAfter = usdc.balanceOf(user1);
        assertEq(usdcAfter - usdcBefore, settlementAmount);
        assertEq(ghbill91.getUserBalance(user1, 1), 0);
        assertEq(ghbill91.balanceOf(user1), 0);
    }

    function test_Redeem_BeforeSettlement_Reverts() public {
        vm.prank(admin);
        ghbill91.createIssuance(RATE, block.timestamp + 91 days, FACE_VALUE, TOTAL_SUPPLY);

        uint256 tokensToBuy = 100 * SCALE;
        uint256 price = ghbill91.currentPrice(1);
        vm.startPrank(user1);
        usdc.approve(address(ghbill91), price * tokensToBuy / SCALE);
        ghbill91.buy(1, tokensToBuy);

        vm.warp(block.timestamp + 91 days);
        vm.expectRevert("Issuance not yet settled");
        ghbill91.redeem(1);
        vm.stopPrank();
    }

    function test_EarlyRedemption_Success() public {
        vm.prank(admin);
        ghbill91.createIssuance(RATE, block.timestamp + 91 days, FACE_VALUE, TOTAL_SUPPLY);

        uint256 tokensToBuy = 1000 * SCALE;  // 1,000 GHBILL
        uint256 price = ghbill91.currentPrice(1);

        vm.startPrank(user1);
        usdc.approve(address(ghbill91), price * tokensToBuy / SCALE);
        ghbill91.buy(1, tokensToBuy);
        vm.stopPrank();

        // Fund contract for early redemption liquidity
        usdc.mint(address(ghbill91), 10_000 * 1e6);

        // Warp 45 days in (halfway)
        vm.warp(block.timestamp + 45 days);

        uint256 usdcBefore = usdc.balanceOf(user1);
        vm.prank(user1);
        ghbill91.requestEarlyRedemption(1);

        uint256 usdcAfter = usdc.balanceOf(user1);
        uint256 received = usdcAfter - usdcBefore;
        uint256 faceValueTotal = tokensToBuy * FACE_VALUE / SCALE;  // 1,000 USDC

        assertTrue(received < faceValueTotal);
        assertTrue(received > 0);
        console.log("Early redemption received (USDC units):", received);
        console.log("Face value would have been (USDC units):", faceValueTotal);
    }

    // ─────────────────────────────────────────────────────────────
    // Transfer Restriction Tests
    // ─────────────────────────────────────────────────────────────

    function test_Transfer_ToUnverifiedUser_Reverts() public {
        vm.prank(admin);
        ghbill91.createIssuance(RATE, block.timestamp + 91 days, FACE_VALUE, TOTAL_SUPPLY);

        uint256 tokensToBuy = 100 * SCALE;
        uint256 price = ghbill91.currentPrice(1);
        vm.startPrank(user1);
        usdc.approve(address(ghbill91), price * tokensToBuy / SCALE);
        ghbill91.buy(1, tokensToBuy);

        vm.expectRevert("Recipient not KYC verified");
        ghbill91.transfer(unverifiedUser, 50 * SCALE);
        vm.stopPrank();
    }

    function test_Transfer_ToVerifiedUser_Succeeds() public {
        vm.prank(admin);
        ghbill91.createIssuance(RATE, block.timestamp + 91 days, FACE_VALUE, TOTAL_SUPPLY);

        uint256 tokensToBuy = 100 * SCALE;
        uint256 price = ghbill91.currentPrice(1);
        vm.startPrank(user1);
        usdc.approve(address(ghbill91), price * tokensToBuy / SCALE);
        ghbill91.buy(1, tokensToBuy);
        assertTrue(ghbill91.transfer(user2, 50 * SCALE));
        vm.stopPrank();

        assertEq(ghbill91.balanceOf(user2), 50 * SCALE);
    }

    // ─────────────────────────────────────────────────────────────
    // Factory Tests
    // ─────────────────────────────────────────────────────────────

    function test_Factory_DeploysAllContracts() public view {
        (address a91, address a182, address a364,) = factory.getContracts();
        assertTrue(a91 != address(0));
        assertTrue(a182 != address(0));
        assertTrue(a364 != address(0));

        assertEq(GHBillToken(a91).MATURITY_DAYS(), 91);
        assertEq(GHBillToken(a182).MATURITY_DAYS(), 182);
        assertEq(GHBillToken(a364).MATURITY_DAYS(), 364);
    }

    function test_Factory_GetUserPortfolio() public {
        vm.prank(admin);
        ghbill91.createIssuance(RATE, block.timestamp + 91 days, FACE_VALUE, TOTAL_SUPPLY);

        uint256 tokensToBuy = 500 * SCALE;  // 500 GHBILL
        uint256 price = ghbill91.currentPrice(1);
        vm.startPrank(user1);
        usdc.approve(address(ghbill91), price * tokensToBuy / SCALE);
        ghbill91.buy(1, tokensToBuy);
        vm.stopPrank();

        (uint256[] memory b91,,) = factory.getUserPortfolio(user1);
        assertEq(b91[0], tokensToBuy);
    }
}
