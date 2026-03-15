import { Router, Response } from "express";
import { z } from "zod";
import db from "../db/db";
import { requireAuth, requireAdmin, type AuthRequest } from "../middleware/auth";
import {
  adminAddToWhitelist,
  adminRemoveFromWhitelist,
  adminCreateIssuance,
  adminSettleIssuance,
  adminBatchAddToWhitelist,
  adminSetTierLimit,
  adminPauseWhitelist,
  adminUnpauseWhitelist,
  getWhitelistStatus,
  getTierLimits,
  getSettlementPool,
  adminDeactivateIssuance,
  adminSetEarlyRedemptionPenalty,
  adminSetPlatformSpread,
  adminWithdrawRevenue,
  adminPauseToken,
  adminUnpauseToken,
  mintUsdc,
} from "../services/blockchain";

const router = Router();
router.use(requireAuth, requireAdmin);

function getAdminKey(): `0x${string}` {
  const key = process.env.ADMIN_PRIVATE_KEY;
  if (!key) throw new Error("ADMIN_PRIVATE_KEY not set");
  return key as `0x${string}`;
}

// ─── KYC Whitelist ────────────────────────────────────────────────────────────

const WhitelistSchema = z.object({
  userId:  z.number().int().positive().optional(),
  address: z.string().startsWith("0x").optional(),
  tier:    z.union([z.literal(1), z.literal(2)]),
});

router.post("/whitelist", async (req: AuthRequest, res: Response) => {
  const parsed = WhitelistSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { userId, address: rawAddress, tier } = parsed.data;
  let ethAddress: string | undefined = rawAddress;

  if (userId) {
    const row = db
      .prepare("SELECT eth_address FROM users WHERE id = ?")
      .get(userId) as { eth_address: string } | undefined;
    if (!row) { res.status(404).json({ error: "User not found" }); return; }
    ethAddress = row.eth_address;
    db.prepare("UPDATE users SET kyc_tier = ? WHERE id = ?").run(tier, userId);
  }

  if (!ethAddress) {
    res.status(400).json({ error: "Provide userId or address" });
    return;
  }

  const txHash = await adminAddToWhitelist(
    getAdminKey(),
    ethAddress as `0x${string}`,
    tier,
  );

  res.json({ txHash, address: ethAddress, tier });
});

router.delete("/whitelist/:address", async (req: AuthRequest, res: Response) => {
  const ethAddress = req.params.address as `0x${string}`;

  const txHash = await adminRemoveFromWhitelist(getAdminKey(), ethAddress);

  db.prepare("UPDATE users SET kyc_tier = 0 WHERE eth_address = ?").run(ethAddress);

  res.json({ txHash, address: ethAddress });
});

// Batch add multiple addresses in one transaction
const BatchWhitelistSchema = z.object({
  entries: z.array(z.object({
    address: z.string().startsWith("0x"),
    tier: z.union([z.literal(1), z.literal(2)]),
  })).min(1),
});

router.post("/whitelist/batch", async (req: AuthRequest, res: Response) => {
  const parsed = BatchWhitelistSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }

  const addresses = parsed.data.entries.map((e) => e.address as `0x${string}`);
  const tiers     = parsed.data.entries.map((e) => e.tier);

  const txHash = await adminBatchAddToWhitelist(getAdminKey(), addresses, tiers);

  // Sync kyc_tier in local DB for any addresses we recognise
  for (let i = 0; i < addresses.length; i++) {
    db.prepare("UPDATE users SET kyc_tier = ? WHERE eth_address = ?")
      .run(tiers[i], addresses[i]);
  }

  res.json({ txHash, count: addresses.length });
});

// Check whitelist status for any address
router.get("/whitelist/:address", async (req: AuthRequest, res: Response) => {
  const ethAddress = req.params.address as `0x${string}`;
  const status = await getWhitelistStatus(ethAddress);
  res.json({
    address: ethAddress,
    isWhitelisted: status.isWhitelisted,
    tier: status.tier,
    investmentLimit: String(status.investmentLimit),
  });
});

// ─── Tier Limits ──────────────────────────────────────────────────────────────

router.get("/tier-limits", async (_req: AuthRequest, res: Response) => {
  const limits = await getTierLimits();
  res.json({ tier1: String(limits.tier1), tier2: String(limits.tier2) });
});

const TierLimitSchema = z.object({
  tier:  z.union([z.literal(1), z.literal(2)]),
  limit: z.string(), // USDC whole units, e.g. "10000" = $10,000
});

router.put("/tier-limits", async (req: AuthRequest, res: Response) => {
  const parsed = TierLimitSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }

  const { tier, limit } = parsed.data;
  const limitLamport = BigInt(limit) * 1_000_000n; // convert dollars to lamport

  const txHash = await adminSetTierLimit(getAdminKey(), tier, limitLamport);
  res.json({ txHash, tier, limit, limitLamport: String(limitLamport) });
});

// ─── Pause / Unpause ─────────────────────────────────────────────────────────

router.post("/whitelist/pause", async (_req: AuthRequest, res: Response) => {
  const txHash = await adminPauseWhitelist(getAdminKey());
  res.json({ txHash, paused: true });
});

router.post("/whitelist/unpause", async (_req: AuthRequest, res: Response) => {
  const txHash = await adminUnpauseWhitelist(getAdminKey());
  res.json({ txHash, paused: false });
});

// ─── Create Issuance ─────────────────────────────────────────────────────────

const IssuanceSchema = z.object({
  contract:     z.enum(["GHBILL-91", "GHBILL-182", "GHBILL-364"]),
  ratePerAnnum: z.number().int().positive(),
  maturityDate: z.number().int().positive(),   // Unix timestamp
  faceValue:    z.string().default("1000000"), // 1.000000 USDC in lamport
  totalSupply:  z.string(),                    // total tokens in lamport units
});

router.post("/issuances", async (req: AuthRequest, res: Response) => {
  const parsed = IssuanceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { contract, ratePerAnnum, maturityDate, faceValue, totalSupply } = parsed.data;

  const txHash = await adminCreateIssuance(
    getAdminKey(),
    contract,
    BigInt(ratePerAnnum),
    BigInt(maturityDate),
    BigInt(faceValue),
    BigInt(totalSupply),
  );

  res.status(201).json({ txHash, contract, ratePerAnnum, maturityDate });
});

// ─── Settle Issuance ─────────────────────────────────────────────────────────

const SettleSchema = z.object({
  contract:   z.enum(["GHBILL-91", "GHBILL-182", "GHBILL-364"]),
  issuanceId: z.number().int().positive(),
  amount:     z.string(),   // USDC amount in lamport units
});

router.post("/settle", async (req: AuthRequest, res: Response) => {
  const parsed = SettleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { contract, issuanceId, amount } = parsed.data;
  const usdcAddress = process.env.USDC_ADDRESS as `0x${string}`;
  if (!usdcAddress) { res.status(500).json({ error: "USDC_ADDRESS not configured" }); return; }

  const txHash = await adminSettleIssuance(
    getAdminKey(),
    contract,
    BigInt(issuanceId),
    BigInt(amount),
    usdcAddress,
  );

  res.json({ txHash });
});

// ─── Deactivate Issuance ─────────────────────────────────────────────────────

const DeactivateSchema = z.object({
  contract:   z.enum(["GHBILL-91", "GHBILL-182", "GHBILL-364"]),
  issuanceId: z.number().int().positive(),
});

router.post("/issuances/deactivate", async (req: AuthRequest, res: Response) => {
  const parsed = DeactivateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }

  const { contract, issuanceId } = parsed.data;
  const txHash = await adminDeactivateIssuance(getAdminKey(), contract, BigInt(issuanceId));
  res.json({ txHash, contract, issuanceId });
});

// ─── Settlement Pool (read) ───────────────────────────────────────────────────

router.get("/issuances/:contract/:id/settlement-pool", async (req: AuthRequest, res: Response) => {
  const label = (req.params.contract as string).toUpperCase();
  const issuanceId = BigInt(req.params.id as string);
  const pool = await getSettlementPool(label, issuanceId);
  res.json({ contract: label, issuanceId: String(issuanceId), settlementPool: String(pool) });
});

// ─── Token Settings (penalty / spread) ───────────────────────────────────────

const PenaltySchema = z.object({
  contract:   z.enum(["GHBILL-91", "GHBILL-182", "GHBILL-364"]),
  penaltyBps: z.number().int().min(0).max(10000),
});

router.put("/issuances/penalty", async (req: AuthRequest, res: Response) => {
  const parsed = PenaltySchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }

  const { contract, penaltyBps } = parsed.data;
  const txHash = await adminSetEarlyRedemptionPenalty(getAdminKey(), contract, BigInt(penaltyBps));
  res.json({ txHash, contract, penaltyBps });
});

const SpreadSchema = z.object({
  contract:  z.enum(["GHBILL-91", "GHBILL-182", "GHBILL-364"]),
  spreadBps: z.number().int().min(0).max(10000),
});

router.put("/issuances/spread", async (req: AuthRequest, res: Response) => {
  const parsed = SpreadSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }

  const { contract, spreadBps } = parsed.data;
  const txHash = await adminSetPlatformSpread(getAdminKey(), contract, BigInt(spreadBps));
  res.json({ txHash, contract, spreadBps });
});

// ─── Revenue Withdrawal ───────────────────────────────────────────────────────

const WithdrawSchema = z.object({
  contract: z.enum(["GHBILL-91", "GHBILL-182", "GHBILL-364"]),
  to:       z.string().startsWith("0x"),
  amount:   z.string(),  // USDC lamport units
});

router.post("/issuances/withdraw", async (req: AuthRequest, res: Response) => {
  const parsed = WithdrawSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }

  const { contract, to, amount } = parsed.data;
  const txHash = await adminWithdrawRevenue(getAdminKey(), contract, to as `0x${string}`, BigInt(amount));
  res.json({ txHash, contract, to, amount });
});

// ─── Token Pause / Unpause ────────────────────────────────────────────────────

const ContractSchema = z.object({
  contract: z.enum(["GHBILL-91", "GHBILL-182", "GHBILL-364"]),
});

router.post("/issuances/pause", async (req: AuthRequest, res: Response) => {
  const parsed = ContractSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }

  const txHash = await adminPauseToken(getAdminKey(), parsed.data.contract);
  res.json({ txHash, contract: parsed.data.contract, paused: true });
});

router.post("/issuances/unpause", async (req: AuthRequest, res: Response) => {
  const parsed = ContractSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }

  const txHash = await adminUnpauseToken(getAdminKey(), parsed.data.contract);
  res.json({ txHash, contract: parsed.data.contract, paused: false });
});

// ─── Mint test USDC (dev/testnet only) ───────────────────────────────────────

const MintUsdcSchema = z.object({
  userId: z.number().int().positive().optional(),
  address: z.string().startsWith("0x").optional(),
  amount: z.string().default("10000"), // whole USDC units, e.g. "10000" = $10,000
});

router.post("/mint-usdc", async (req: AuthRequest, res: Response) => {
  const parsed = MintUsdcSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }

  const { userId, amount } = parsed.data;
  let ethAddress: string | undefined = parsed.data.address;

  if (userId) {
    const row = db.prepare("SELECT eth_address FROM users WHERE id = ?").get(userId) as { eth_address: string } | undefined;
    if (!row) { res.status(404).json({ error: "User not found" }); return; }
    ethAddress = row.eth_address;
  }

  if (!ethAddress) { res.status(400).json({ error: "Provide userId or address" }); return; }

  const amountLamport = BigInt(amount) * 1_000_000n;
  const txHash = await mintUsdc(getAdminKey(), ethAddress as `0x${string}`, amountLamport);
  res.json({ txHash, address: ethAddress, amount, amountLamport: String(amountLamport) });
});

// ─── List all users (for KYC management UI) ──────────────────────────────────

router.get("/users", (_req: AuthRequest, res: Response) => {
  const users = db
    .prepare("SELECT id, email, eth_address, kyc_tier, is_admin, created_at FROM users ORDER BY created_at DESC")
    .all();
  res.json(users);
});

export default router;
