# GHBILL — Tokenized Ghana T-Bills on Base

A full-stack platform for issuing, buying, and redeeming tokenized Ghana Treasury Bills on the Base blockchain. Users register, complete KYC, and invest in T-Bills using USDC — no crypto wallet or MetaMask required. The backend manages custodial wallets on their behalf.

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Smart Contracts](#smart-contracts)
  - [Build & Test](#build--test)
  - [Local Anvil](#1-local-anvil)
  - [Base Sepolia Testnet](#2-base-sepolia-testnet)
  - [Base Mainnet](#3-base-mainnet)
  - [Reading Deployed Addresses](#reading-deployed-addresses)
- [Backend](#backend)
- [Frontend](#frontend)
- [Environment Variables](#environment-variables)
- [Useful Cast Commands](#useful-cast-commands)
- [API Reference](#api-reference)
- [Quick Start](#quick-start-anvil--all-in-one)

---

## Architecture Overview

```
┌─────────────────────┐        REST/JSON        ┌──────────────────────────────┐
│  Vite + React (SPA) │ ◄──────────────────────► │  Node.js + Express + SQLite  │
│  port 5173          │                          │  port 3001                   │
│                     │                          │                              │
│  - Browse issuances │                          │  - Auth (JWT cookie)         │
│  - Buy / redeem     │                          │  - Custodial wallet mgmt     │
│  - Portfolio view   │                          │  - Tx signing (viem)         │
│  - Admin KYC panel  │                          │  - Blockchain reads/writes   │
└─────────────────────┘                          └──────────┬───────────────────┘
                                                            │  viem RPC
                                                            ▼
                                                   Anvil / Base Sepolia / Base Mainnet
                                                   ┌─────────────────────────────┐
                                                   │  GHBillWhitelist (KYC)      │
                                                   │  GHBillFactory              │
                                                   │  GHBillToken ×3             │
                                                   │    GHBILL-91  (91-day)      │
                                                   │    GHBILL-182 (182-day)     │
                                                   │    GHBILL-364 (364-day)     │
                                                   └─────────────────────────────┘
```

---

## Project Structure

```
GHBILL/
├── src/                          # Solidity smart contracts
│   ├── IGHBill.sol               # Shared interface & Issuance struct
│   ├── GHBillWhitelist.sol       # KYC whitelist (shared across all tokens)
│   ├── GHBillFactory.sol         # Deploys & registers all 3 token contracts
│   └── GHBillToken.sol           # ERC-20 T-Bill token (91 / 182 / 364 day)
├── script/
│   └── Deploy.s.sol              # Foundry deployment script (all networks)
├── test/                         # Forge tests
├── lib/                          # forge install dependencies
│   ├── forge-std/
│   └── openzeppelin-contracts/
├── foundry.toml
│
└── ghbill-app/
    ├── backend/
    │   ├── src/
    │   │   ├── index.ts          # Express entry point
    │   │   ├── db/               # SQLite schema & singleton
    │   │   ├── contracts/        # viem client + ABI wrappers
    │   │   ├── routes/           # auth, users, issuances, transactions, admin
    │   │   ├── services/         # wallet encryption, blockchain helpers, JWT
    │   │   └── middleware/       # requireAuth, requireAdmin
    │   ├── data/                 # ghbill.db (auto-created on first run)
    │   └── package.json
    │
    └── frontend/
        ├── src/
        │   ├── pages/            # Login, Register, Dashboard, Issuance, Admin
        │   ├── api/              # Typed fetch wrappers
        │   ├── hooks/            # TanStack Query hooks
        │   └── components/       # Layout, CopyAddress
        ├── vite.config.ts        # Proxies /api → localhost:3001
        └── package.json
```

---

## Prerequisites

| Tool | Version | Install |
|------|---------|---------|
| Node.js | >= 20 | https://nodejs.org |
| Foundry | latest | `curl -L https://foundry.paradigm.xyz \| bash && foundryup` |
| Git | any | — |

### Cloning

This repo uses **git submodules** for its Solidity dependencies (`forge-std` and `openzeppelin-contracts`). Clone with:

```bash
git clone --recurse-submodules https://github.com/YOUR_USERNAME/ghbill.git
```

If you already cloned without the flag, fetch the submodules after the fact:

```bash
git submodule update --init --recursive
```

---

## Smart Contracts

### Build & Test

```bash
# Install Solidity dependencies
forge install

# Compile all contracts
forge build

# Run the full test suite
forge test

# Run tests with verbose output and gas report
forge test -vvv --gas-report

# Run a single test file
forge test --match-path test/GHBillToken.t.sol -vvv
```

---

### 1. Local Anvil

The fastest way to get started. Anvil launches a local chain with 10 pre-funded accounts (10,000 ETH each).

**Step 1 — start Anvil in a terminal:**
```bash
anvil
```

Anvil prints 10 accounts and keys. **Account 0** is used as deployer and admin by the script:
```
Private Key: 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
Address:     0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
```

**Step 2 — deploy:**
```bash
forge script script/Deploy.s.sol \
  --rpc-url http://127.0.0.1:8545 \
  --broadcast
```

The script auto-detects Anvil (chain ID 31337) and:
- Deploys a **MockUSDC** contract (no real USDC needed)
- Mints 1,000,000 USDC to the admin address
- Deploys `GHBillWhitelist`, `GHBillFactory`, and all 3 `GHBillToken` contracts
- Prints a summary of all addresses

**Step 3 — paste the printed addresses** into `ghbill-app/backend/.env` (see [Environment Variables](#environment-variables)).

---

### 2. Base Sepolia Testnet

**Prerequisites:**
- A wallet funded with Base Sepolia ETH — get some from:
    - https://www.coinbase.com/en-gb/developer-platform/products/faucet
- A Basescan API key from https://basescan.io/myapikey

**Set root `.env`:**
```bash
PRIVATE_KEY=0xYOUR_DEPLOYER_PRIVATE_KEY
ADMIN_ADDRESS=0xYOUR_ADMIN_WALLET_ADDRESS
BASESCAN_API_KEY=YOUR_BASESCAN_API_KEY
```

**Deploy:**
```bash
forge script script/Deploy.s.sol \
  --rpc-url base_sepolia \
  --private-key $PRIVATE_KEY \
  --broadcast \
  --verify
```

`--verify` automatically submits all contracts to Basescan using your API key.

**USDC on Base Sepolia:**
The deploy script uses the Circle testnet USDC at `0x036CbD53842c5426634e7929541eC2318f3dCF7e`. You can get testnet USDC from https://faucet.circle.com.

---

### 3. Base Mainnet

**Prerequisites:**
- Deployer wallet with real ETH on Base (approximately 0.01 ETH covers all deployments)
- A secure `ADMIN_ADDRESS` — strongly recommended to use a hardware wallet or a Gnosis Safe multisig in production

**Set root `.env`:**
```bash
PRIVATE_KEY=0xYOUR_DEPLOYER_PRIVATE_KEY
ADMIN_ADDRESS=0xYOUR_MULTISIG_OR_ADMIN_ADDRESS
BASESCAN_API_KEY=YOUR_BASESCAN_API_KEY
```

**Deploy:**
```bash
forge script script/Deploy.s.sol \
  --rpc-url base \
  --private-key $PRIVATE_KEY \
  --broadcast \
  --verify \
  --slow
```

`--slow` sends one transaction at a time and waits for confirmation — recommended on mainnet to avoid nonce collisions.

Real USDC on Base Mainnet (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`) is hardcoded in the deploy script and used automatically.

**After deployment — grant roles to your backend hot wallet:**

The deploy script grants all roles to `ADMIN_ADDRESS`. In production, grant only the minimum required roles to the backend wallet:

```bash
# Grant ISSUANCE_MANAGER_ROLE on each token contract
for ADDR in $GHBILL91 $GHBILL182 $GHBILL364; do
  cast send $ADDR \
    "grantRole(bytes32,address)" \
    $(cast keccak "ISSUANCE_MANAGER_ROLE") \
    $BACKEND_WALLET \
    --rpc-url https://mainnet.base.org \
    --private-key $ADMIN_PRIVATE_KEY
done

# Grant SETTLEMENT_ROLE on each token contract
for ADDR in $GHBILL91 $GHBILL182 $GHBILL364; do
  cast send $ADDR \
    "grantRole(bytes32,address)" \
    $(cast keccak "SETTLEMENT_ROLE") \
    $BACKEND_WALLET \
    --rpc-url https://mainnet.base.org \
    --private-key $ADMIN_PRIVATE_KEY
done

# Grant KYC_ADMIN_ROLE on the whitelist
cast send $WHITELIST \
  "grantRole(bytes32,address)" \
  $(cast keccak "KYC_ADMIN_ROLE") \
  $BACKEND_WALLET \
  --rpc-url https://mainnet.base.org \
  --private-key $ADMIN_PRIVATE_KEY
```

---


## Backend

### Install & Run

```bash
cd ghbill-app/backend
npm install

# Development — restarts automatically on file changes
npm run dev

# Production
npm run build
npm start
```

The server starts on `http://localhost:3001` and creates `data/ghbill.db` automatically on the first run.

### Promoting a User to Admin

Register a user via the frontend, then set `is_admin` directly in the database:

```bash
sqlite3 ghbill-app/backend/data/ghbill.db \
  "UPDATE users SET is_admin = 1 WHERE email = 'admin@example.com';"
```

Restart the backend (or just re-login) for the change to take effect.

---

## Frontend

### Install & Run

```bash
cd ghbill-app/frontend
npm install

# Development server — proxies /api to localhost:3001
npm run dev

# Production build
npm run build
npm run preview   # preview the production build locally
```

The dev server runs on `http://localhost:5173`. All `/api/*` requests are proxied to `localhost:3001` — no CORS configuration needed during development.

---

## Environment Variables

### Root `.env` (used by Foundry scripts only)

```bash
# Deployer private key — passed to forge script via --private-key $PRIVATE_KEY
PRIVATE_KEY=0xYOUR_DEPLOYER_PRIVATE_KEY

# Address that receives admin roles on deployed contracts
# On Anvil this is set automatically to msg.sender — you can leave this blank
ADMIN_ADDRESS=0xYOUR_ADMIN_WALLET_ADDRESS

# From https://basescan.io/myapikey — required for --verify flag
BASESCAN_API_KEY=YOUR_BASESCAN_API_KEY
```

### `ghbill-app/backend/.env`

```bash
# ── Server ────────────────────────────────────────────────────────────
PORT=3001
FRONTEND_URL=http://localhost:5173

# ── Database ──────────────────────────────────────────────────────────
DATABASE_PATH=./data/ghbill.db

# ── RPC endpoint — uncomment the one you want ─────────────────────────
RPC_URL=http://127.0.0.1:8545           # Local Anvil
# RPC_URL=https://sepolia.base.org      # Base Sepolia
# RPC_URL=https://mainnet.base.org      # Base Mainnet

# ── Contract addresses ─────────────────────────────────────────────────
# Copy these from the forge script deployment output
FACTORY_ADDRESS=0x...
GHBILL91_ADDRESS=0x...
GHBILL182_ADDRESS=0x...
GHBILL364_ADDRESS=0x...
WHITELIST_ADDRESS=0x...

# ── USDC token address ─────────────────────────────────────────────────
# Anvil:    printed by the deploy script (MockUSDC address)
# Sepolia:  0x036CbD53842c5426634e7929541eC2318f3dCF7e
# Mainnet:  0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
USDC_ADDRESS=0x...

# ── Admin / backend hot wallet ─────────────────────────────────────────
# Must hold: ISSUANCE_MANAGER_ROLE, SETTLEMENT_ROLE, KYC_ADMIN_ROLE
# Also used to seed new user wallets with ETH for gas
#
# Anvil default account #0 (pre-funded with 10,000 ETH — safe to use locally):
ADMIN_PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
#
# Testnet / Mainnet: use your own key — never commit it to git

# ── Encryption secret ──────────────────────────────────────────────────
# 32-byte hex string used to AES-256-GCM encrypt all user private keys stored in the DB
# Generate one: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
ENCRYPTION_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx

# ── JWT secret ─────────────────────────────────────────────────────────
# Long random string used to sign session tokens
# Generate one: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
JWT_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

> **Never commit `.env` files.** The `.gitignore` already excludes them. On production servers, inject these as environment variables through your hosting provider (Railway, Render, Fly.io, etc.).


Set these shell variables first to keep commands concise:

```bash
export RPC=http://127.0.0.1:8545
export ADMIN_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
export ADMIN=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266

# Paste your deployed addresses:
export WHITELIST=0x...
export FACTORY=0x...
export GHBILL91=0x...
export GHBILL182=0x...
export GHBILL364=0x...
export USDC=0x...
```

### Chain & Wallet Info

```bash
# Current block number
cast block-number --rpc-url $RPC

# ETH balance (in wei)
cast balance $ADMIN --rpc-url $RPC

# ETH balance (human-readable ether)
cast balance $ADMIN --rpc-url $RPC --ether

# USDC balance (raw lamport units — divide by 1e6 for dollars)
cast call $USDC "balanceOf(address)(uint256)" $ADMIN --rpc-url $RPC
```

### Send ETH to a Wallet

```bash
# Fund a custodial wallet with 0.05 ETH for gas
cast send 0xUSER_WALLET \
  --value 0.05ether \
  --rpc-url $RPC \
  --private-key $ADMIN_KEY
```

### MockUSDC — Mint Test Funds (Anvil only)

```bash
# Mint 50,000 USDC to an address (50000 * 1e6 = 50_000_000_000 lamport)
cast send $USDC \
  "mint(address,uint256)" \
  0xRECIPIENT 50000000000 \
  --rpc-url $RPC \
  --private-key $ADMIN_KEY

# Check USDC balance
cast call $USDC "balanceOf(address)(uint256)" 0xRECIPIENT --rpc-url $RPC
```

### KYC Whitelist

```bash
# Add a user at Tier 1 (Basic KYC — $10k limit)
cast send $WHITELIST \
  "addToWhitelist(address,uint8)" 0xUSER 1 \
  --rpc-url $RPC --private-key $ADMIN_KEY

# Add a user at Tier 2 (Enhanced KYC — $100k limit)
cast send $WHITELIST \
  "addToWhitelist(address,uint8)" 0xUSER 2 \
  --rpc-url $RPC --private-key $ADMIN_KEY

# Remove a user from the whitelist
cast send $WHITELIST \
  "removeFromWhitelist(address)" 0xUSER \
  --rpc-url $RPC --private-key $ADMIN_KEY

# Check whitelist status
cast call $WHITELIST "isWhitelisted(address)(bool)" 0xUSER --rpc-url $RPC

# Get KYC tier
cast call $WHITELIST "getKycTier(address)(uint8)" 0xUSER --rpc-url $RPC

# Get investment limit in lamport (divide by 1e6 for dollars)
cast call $WHITELIST "getInvestmentLimit(address)(uint256)" 0xUSER --rpc-url $RPC

# Update Tier 1 limit to $20,000
cast send $WHITELIST \
  "setTierLimit(uint8,uint256)" 1 20000000000 \
  --rpc-url $RPC --private-key $ADMIN_KEY
```

### Issuances

```bash
# Compute maturity timestamp (91 days from now)
MATURITY=$(date -v+91d +%s)   # macOS
MATURITY=$(date -d "+91 days" +%s)   # Linux

# Create a new issuance on GHBILL-91
# Args: ratePerAnnum (bps, 2550 = 25.50%), maturityDate (unix ts),
#       faceValue (lamport, 1000000 = $1.00), totalSupply (lamport tokens)
cast send $GHBILL91 \
  "createIssuance(uint256,uint256,uint256,uint256)" \
  2550 $MATURITY 1000000 100000000000 \
  --rpc-url $RPC --private-key $ADMIN_KEY

# Get total number of issuances
cast call $GHBILL91 "issuanceCount()(uint256)" --rpc-url $RPC

# Get issuance details (returns raw tuple)
cast call $GHBILL91 "getIssuance(uint256)" 1 --rpc-url $RPC

# Get current accreted price for issuance #1 (in lamport)
cast call $GHBILL91 "currentPrice(uint256)(uint256)" 1 --rpc-url $RPC

# Get all active issuances
cast call $GHBILL91 "getActiveIssuances()" --rpc-url $RPC

# Get a user's token balance for issuance #1
cast call $GHBILL91 \
  "getUserBalance(address,uint256)(uint256)" \
  0xUSER 1 --rpc-url $RPC

# Get settlement pool balance for issuance #1
cast call $GHBILL91 "getSettlementPool(uint256)(uint256)" 1 --rpc-url $RPC

# Deactivate issuance #1 (stops new purchases — irreversible)
cast send $GHBILL91 \
  "deactivateIssuance(uint256)" 1 \
  --rpc-url $RPC --private-key $ADMIN_KEY
```

### Settle an Issuance (fund redemptions)

```bash
# First approve the token contract to pull USDC from admin
# Amount: number of tokens sold × face value (e.g. 1000 tokens × $1 = 1000000000 lamport)
cast send $USDC \
  "approve(address,uint256)" $GHBILL91 1000000000 \
  --rpc-url $RPC --private-key $ADMIN_KEY

# Then settle
cast send $GHBILL91 \
  "settleIssuance(uint256,uint256)" 1 1000000000 \
  --rpc-url $RPC --private-key $ADMIN_KEY
```

### Token Settings

```bash
# Set early redemption penalty to 3% (300 bps)
cast send $GHBILL91 \
  "setEarlyRedemptionPenalty(uint256)" 300 \
  --rpc-url $RPC --private-key $ADMIN_KEY

# Set platform spread to 0.5% (50 bps)
cast send $GHBILL91 \
  "setPlatformSpread(uint256)" 50 \
  --rpc-url $RPC --private-key $ADMIN_KEY

# Read current values
cast call $GHBILL91 "earlyRedemptionPenaltyBps()(uint256)" --rpc-url $RPC
cast call $GHBILL91 "platformSpreadBps()(uint256)" --rpc-url $RPC

# Withdraw platform spread revenue to any address
cast send $GHBILL91 \
  "withdrawRevenue(address,uint256)" 0xRECIPIENT 500000000 \
  --rpc-url $RPC --private-key $ADMIN_KEY
```

### Access Control (Roles)

```bash
# Compute role hashes
cast keccak "ISSUANCE_MANAGER_ROLE"
cast keccak "SETTLEMENT_ROLE"
cast keccak "KYC_ADMIN_ROLE"
cast keccak "PAUSER_ROLE"
cast keccak "DEFAULT_ADMIN_ROLE"

# Check if an address has a role
cast call $GHBILL91 \
  "hasRole(bytes32,address)(bool)" \
  $(cast keccak "ISSUANCE_MANAGER_ROLE") \
  0xADDRESS \
  --rpc-url $RPC

# Grant a role
cast send $GHBILL91 \
  "grantRole(bytes32,address)" \
  $(cast keccak "ISSUANCE_MANAGER_ROLE") \
  0xADDRESS \
  --rpc-url $RPC --private-key $ADMIN_KEY

# Revoke a role
cast send $GHBILL91 \
  "revokeRole(bytes32,address)" \
  $(cast keccak "ISSUANCE_MANAGER_ROLE") \
  0xADDRESS \
  --rpc-url $RPC --private-key $ADMIN_KEY
```

### Emergency Controls

```bash
# Pause a token contract (halts all buys, transfers, and redemptions)
cast send $GHBILL91 "pause()" \
  --rpc-url $RPC --private-key $ADMIN_KEY

# Unpause
cast send $GHBILL91 "unpause()" \
  --rpc-url $RPC --private-key $ADMIN_KEY

# Check pause state
cast call $GHBILL91 "paused()(bool)" --rpc-url $RPC

# Pause the KYC whitelist (new buys will fail for everyone)
cast send $WHITELIST "pause()" \
  --rpc-url $RPC --private-key $ADMIN_KEY

cast send $WHITELIST "unpause()" \
  --rpc-url $RPC --private-key $ADMIN_KEY
```

### Factory

```bash
# Get all deployed token contract addresses
cast call $FACTORY "getContracts()" --rpc-url $RPC

# Get a user's portfolio balances across all issuances
cast call $FACTORY \
  "getUserPortfolio(address)" \
  0xUSER --rpc-url $RPC
```

### Inspect & Decode

```bash
# Look up a transaction by hash
cast tx 0xTX_HASH --rpc-url $RPC

# Look up a transaction receipt (confirmations, gas used, logs)
cast receipt 0xTX_HASH --rpc-url $RPC

# Decode a known return value manually
cast --abi-decode "balanceOf(address)(uint256)" 0xRETURN_DATA

# Convert lamport to dollars (USDC has 6 decimals, not 18)
# e.g. 94539300 lamport = 94.5393 USDC
python3 -c "print(94539300 / 1e6)"

# Convert wei to ether
cast --to-unit 1000000000000000000 ether
```

---

## API Reference

All endpoints are prefixed with `/api`. Authentication uses an `httpOnly` JWT cookie set on login/register.

### Auth

| Method | Path | Body | Description |
|--------|------|------|-------------|
| `POST` | `/api/auth/register` | `{ email, password }` | Create account + generate custodial wallet |
| `POST` | `/api/auth/login` | `{ email, password }` | Authenticate, sets JWT cookie |
| `POST` | `/api/auth/logout` | — | Clear session cookie |

### Users

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/users/me` | Profile, ETH address, KYC tier |
| `GET` | `/api/users/me/portfolio` | Token balances across all issuances |
| `GET` | `/api/users/me/balance/:contract/:id` | Balance for one specific issuance |
| `GET` | `/api/users/me/transactions` | Transaction history |

### Issuances

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/issuances` | All issuances across all contracts with current price |
| `GET` | `/api/issuances/:contract/:id` | Single issuance detail |

### Transactions

| Method | Path | Body | Description |
|--------|------|------|-------------|
| `POST` | `/api/transactions/buy` | `{ contract, issuanceId, tokenAmount }` | Buy tokens (USDC approve + buy) |
| `POST` | `/api/transactions/redeem` | `{ contract, issuanceId }` | Redeem at maturity for face value |
| `POST` | `/api/transactions/early-redeem` | `{ contract, issuanceId }` | Early redemption with penalty |

### Admin (requires `is_admin = 1` in DB)

| Method | Path | Body | Description |
|--------|------|------|-------------|
| `GET` | `/api/admin/users` | — | List all users |
| `POST` | `/api/admin/whitelist` | `{ userId, tier }` | KYC approve a user by DB id |
| `DELETE` | `/api/admin/whitelist/:address` | — | Remove from whitelist |
| `POST` | `/api/admin/whitelist/batch` | `{ entries: [{address, tier}] }` | Bulk KYC approval |
| `GET` | `/api/admin/whitelist/:address` | — | Check whitelist status of an address |
| `POST` | `/api/admin/whitelist/pause` | — | Pause KYC whitelist contract |
| `POST` | `/api/admin/whitelist/unpause` | — | Unpause KYC whitelist contract |
| `GET` | `/api/admin/tier-limits` | — | Current Tier 1/2 USDC investment limits |
| `PUT` | `/api/admin/tier-limits` | `{ tier, limit }` | Update investment limit (whole USD) |
| `POST` | `/api/admin/issuances` | `{ contract, ratePerAnnum, maturityDate, faceValue, totalSupply }` | Create issuance |
| `POST` | `/api/admin/settle` | `{ contract, issuanceId, amount }` | Settle — fund the redemption pool |
| `POST` | `/api/admin/issuances/deactivate` | `{ contract, issuanceId }` | Stop new purchases (irreversible) |
| `GET` | `/api/admin/issuances/:contract/:id/settlement-pool` | — | View settlement pool balance |
| `PUT` | `/api/admin/issuances/penalty` | `{ contract, penaltyBps }` | Set early redemption penalty |
| `PUT` | `/api/admin/issuances/spread` | `{ contract, spreadBps }` | Set platform spread |
| `POST` | `/api/admin/issuances/withdraw` | `{ contract, to, amount }` | Withdraw platform spread revenue |
| `POST` | `/api/admin/issuances/pause` | `{ contract }` | Pause a token contract |
| `POST` | `/api/admin/issuances/unpause` | `{ contract }` | Unpause a token contract |
| `POST` | `/api/admin/mint-usdc` | `{ userId \| address, amount }` | Mint test USDC (dev/testnet only) |

---

## Quick Start (Anvil — All in One)

```bash
# 1. Start local chain (keep this terminal open)
anvil

# 2. Deploy contracts (new terminal)
forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
# → copy the printed addresses into ghbill-app/backend/.env

# 3. Start backend (new terminal)
cd ghbill-app/backend
cp .env.example .env   # edit with the addresses from step 2
npm install
npm run dev

# 4. Start frontend (new terminal)
cd ghbill-app/frontend
npm install
npm run dev

# 5. Open http://localhost:5173
#    - Register a new user
#    - Promote them to admin via sqlite3 (see Backend section)
#    - Log in as admin and create an issuance
#    - Register a second user, KYC them in the admin panel
#    - Buy T-Bill tokens as the second user
```
