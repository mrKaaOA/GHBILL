// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IGHBill {
    struct Issuance {
        uint256 id;
        uint256 ratePerAnnum;    // in basis points e.g. 2550 = 25.50%
        uint256 maturityDate;    // unix timestamp
        uint256 issuanceDate;    // unix timestamp
        uint256 faceValue;       // in USDC (6 decimals) per token
        uint256 totalSupply;     // total tokens available for this issuance
        uint256 sold;            // tokens sold so far
        bool active;             // can users still buy this issuance
    }

    event IssuanceCreated(
        uint256 indexed issuanceId,
        uint256 ratePerAnnum,
        uint256 maturityDate,
        uint256 faceValue,
        uint256 totalSupply
    );

    event TokensPurchased(
        uint256 indexed issuanceId,
        address indexed buyer,
        uint256 amount,
        uint256 pricePaid
    );

    event TokensRedeemed(
        uint256 indexed issuanceId,
        address indexed redeemer,
        uint256 amount,
        uint256 proceedsUsdc
    );

    event EarlyRedemptionRequested(
        uint256 indexed issuanceId,
        address indexed redeemer,
        uint256 amount,
        uint256 penaltyApplied
    );

    event IssuanceDeactivated(uint256 indexed issuanceId);

    function createIssuance(
        uint256 ratePerAnnum,
        uint256 maturityDate,
        uint256 faceValue,
        uint256 totalSupply
    ) external returns (uint256 issuanceId);

    function buy(
        uint256 issuanceId,
        uint256 tokenAmount
    ) external;

    function redeem(uint256 issuanceId) external;

    function requestEarlyRedemption(uint256 issuanceId) external;

    function currentPrice(uint256 issuanceId) external view returns (uint256);

    function getIssuance(uint256 issuanceId) external view returns (Issuance memory);

    function getUserBalance(
        address user,
        uint256 issuanceId
    ) external view returns (uint256);
}
