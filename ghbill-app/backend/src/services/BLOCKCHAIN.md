# blockchain.ts — Function Reference

This file is the bridge between the Node.js backend and the smart contracts on-chain.
It has two categories of functions:

- **Reads** — fetch data from the blockchain. Free, no gas, no signing required.
- **Writes** — send transactions that change on-chain state. Require a private key to sign and cost gas.

---

## Types

### `IssuanceData`
Mirrors the `Issuance` struct from the Solidity contract. All numbers are `bigint` because
Solidity integers are 256-bit — larger than JavaScript's `number` can safely handle.

| Field | Type | Description |
|-------|------|-------------|
| `id` | `bigint` | Sequential ID (1, 2, 3…) |
| `ratePerAnnum` | `bigint` | Annual rate in basis points × 100 (e.g. `2550` = 25.50%) |
| `maturityDate` | `bigint` | Unix timestamp when the bill matures |
| `issuanceDate` | `bigint` | Unix timestamp when the bill was created |
| `faceValue` | `bigint` | USDC value at maturity, in lamport units (6 decimals, so `1000000` = $1.00) |
| `totalSupply` | `bigint` | Max tokens available, in lamport units |
| `sold` | `bigint` | How many lamport units have been sold so far |
| `active` | `boolean` | Whether the issuance is still open for purchase |

### `IssuanceWithPrice`
Extends `IssuanceData` with two extra fields added by the backend:

| Field | Type | Description |
|-------|------|-------------|
| `currentPrice` | `bigint` | Live discounted price right now, in lamport units |
| `contract` | `string` | Which token contract this belongs to (`"GHBILL-91"`, `"GHBILL-182"`, `"GHBILL-364"`) |

---

## Read Functions

These call `publicClient.readContract()` — they query the blockchain without any signing or gas.

---

### `getIssuance(contractLabel, issuanceId)`
Fetches the full details of one specific issuance.

```
getIssuance("GHBILL-91", 1n)
→ { id: 1n, ratePerAnnum: 2550n, maturityDate: ..., sold: ..., active: true, ... }
```

- `contractLabel` — which token: `"GHBILL-91"`, `"GHBILL-182"`, or `"GHBILL-364"`
- `issuanceId` — the ID of the issuance (starts at 1)

---

### `getCurrentPrice(contractLabel, issuanceId)`
Returns the current buy price for one token of a given issuance, in USDC lamport units.

```
getCurrentPrice("GHBILL-91", 1n)
→ 943210n   // ≈ $0.9432 USDC
```

The price is calculated on-chain using a discount formula:
`faceValue / (1 + rate × daysRemaining / 364)`, plus a 0.5% platform spread.
It increases every day as the bill approaches maturity, reaching `faceValue` on maturity date.

---

### `getIssuanceCount(contractLabel)`
Returns how many issuances have ever been created for a given token contract.

```
getIssuanceCount("GHBILL-91")  →  3n   // 3 issuances created so far
```

Used internally by `getAllIssuances()` to know how many to loop over.

---

### `getAllIssuances()`
Fetches every **active** issuance across all three token contracts (GHBILL-91, GHBILL-182,
GHBILL-364) and attaches the current price to each one.

This is what powers the `GET /api/issuances` endpoint — the list of investments
a user can browse and buy on the dashboard.

Skips inactive issuances (ones that have been deactivated by admin).

---

### `getUserPortfolio(ethAddress)`
Asks the factory contract for a user's token balances across every issuance in all
three contracts at once.

```
getUserPortfolio("0xabc...")
→ {
    balances91:  [500000000n, 0n],   // 500 tokens in issuance #1, 0 in #2
    balances182: [0n],
    balances364: [200000000n]
  }
```

Values are in lamport units (divide by 1,000,000 to get whole token count).
This is one contract call to the factory instead of nine separate calls.

---

### `getUserBalance(contractLabel, ethAddress, issuanceId)`
Returns one user's token balance for a specific issuance on a specific contract.
More targeted than `getUserPortfolio` — use when you only need one number.

---

## Write Functions

These send real transactions to the blockchain. Each follows the same viem pattern:

1. `simulateContract()` — dry-run the transaction to catch errors before spending gas
2. `writeContract()` — sign and broadcast the real transaction
3. Returns the transaction hash (`0x...`) which can be looked up on a block explorer

All write functions accept an `encryptedKey` — the user's private key as stored in the
database (AES-256-GCM encrypted). The function decrypts it internally, uses it to sign,
and never returns or logs the raw key.

---

### `buyTokens(encryptedKey, contractLabel, issuanceId, tokenAmount, usdcAddress, usdcAbi)`
Executes a purchase on behalf of a user. Two on-chain transactions happen in sequence:

1. **Approve** — the user's wallet tells the USDC contract to allow the GHBill token
   contract to pull the required USDC amount. This is a standard ERC20 pattern —
   a contract cannot take tokens from your wallet without your explicit approval.

2. **Buy** — calls `buy(issuanceId, tokenAmount)` on the GHBill token contract,
   which pulls the USDC and mints the T-bill tokens to the user's address.

The cost is computed automatically: `currentPrice × tokenAmount / 1_000_000`.

- `tokenAmount` is in lamport units (e.g. `1000 * 1_000_000n` = 1,000 whole tokens)

---

### `redeemTokens(encryptedKey, contractLabel, issuanceId)`
Redeems a user's T-bill tokens **after** the issuance has matured and been settled by admin.

Calls `redeem(issuanceId)` on-chain. The contract burns the user's tokens and transfers
USDC back to them at face value ($1.00 per token).

Will revert on-chain (and throw here) if called before maturity or before settlement.

---

### `earlyRedeemTokens(encryptedKey, contractLabel, issuanceId)`
Lets a user exit their position before maturity. Calls `requestEarlyRedemption(issuanceId)`.

The user receives the current market price (which is less than face value), taking a loss
relative to holding until maturity. The contract handles the penalty calculation.

---

### `adminAddToWhitelist(adminEncryptedKey, userAddress, tier)`
Calls `addToWhitelist(address, tier)` on the GHBillWhitelist contract.

Only the admin wallet (which holds `KYC_ADMIN_ROLE` on-chain) can do this.
- `tier 1` — basic KYC, up to $10,000 USDC investment limit
- `tier 2` — enhanced KYC, up to $100,000 USDC investment limit

Without being whitelisted, a user's wallet address cannot buy or receive tokens.

---

### `adminRemoveFromWhitelist(adminEncryptedKey, userAddress)`
Calls `removeFromWhitelist(address)` on the whitelist contract.

Used when a user fails re-KYC or needs to be blocked. Their existing token balances
are unaffected but they can no longer buy or transfer tokens.

---

### `adminCreateIssuance(adminEncryptedKey, contractLabel, ratePerAnnum, maturityDate, faceValue, totalSupply)`
Calls `createIssuance(...)` on a GHBill token contract to open a new round of T-bills
for purchase.

Only the admin wallet (which holds `ISSUANCE_MANAGER_ROLE`) can call this.
In production this would be called after each Bank of Ghana auction publishes the new rate.

| Param | Example | Meaning |
|-------|---------|---------|
| `ratePerAnnum` | `2550n` | 25.50% annual rate |
| `maturityDate` | `1234567890n` | Unix timestamp 91 days from now |
| `faceValue` | `1000000n` | $1.00 per token at maturity |
| `totalSupply` | `100000000000n` | 100,000 tokens available |
