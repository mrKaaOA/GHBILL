import { Router, Response } from "express";
import { z } from "zod";
import db from "../db/db";
import { requireAuth, type AuthRequest } from "../middleware/auth";
import {
  buyTokens,
  redeemTokens,
  earlyRedeemTokens,
} from "../services/blockchain";

const router = Router();

// Minimal ERC20 ABI for USDC approve
const ERC20_ABI = [
  {
    name: "approve",
    type: "function",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
  },
] as const;

function getUser(userId: number) {
  return db
    .prepare("SELECT eth_address, encrypted_private_key FROM users WHERE id = ?")
    .get(userId) as
    | { eth_address: string; encrypted_private_key: string }
    | undefined;
}

function recordTx(
  userId: number,
  type: string,
  contract: string,
  issuanceId: number,
  amountUnits: string,
  txHash: string
) {
  db.prepare(
    `INSERT INTO transactions (user_id, type, contract, issuance_id, amount_units, tx_hash, status)
     VALUES (?, ?, ?, ?, ?, ?, 'confirmed')`
  ).run(userId, type, contract, issuanceId, amountUnits, txHash);
}

// ─── Buy ─────────────────────────────────────────────────────────────────────

const BuySchema = z.object({
  contract:   z.enum(["GHBILL-91", "GHBILL-182", "GHBILL-364"]),
  issuanceId: z.number().int().positive(),
  tokens:     z.string(), // bigint as string — whole token units (e.g. "100")
});

router.post("/buy", requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = BuySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const user = getUser(req.user!.userId);
  if (!user) { res.status(404).json({ error: "User not found" }); return; }

  const { contract, issuanceId, tokens } = parsed.data;
  const SCALE = 1_000_000n;
  const tokenAmount = BigInt(tokens) * SCALE;  // convert to Lamport units

  const usdcAddress = process.env.USDC_ADDRESS as `0x${string}`;
  if (!usdcAddress) { res.status(500).json({ error: "USDC_ADDRESS not configured" }); return; }

  const txHash = await buyTokens(
    user.encrypted_private_key,
    contract,
    BigInt(issuanceId),
    tokenAmount,
    usdcAddress,
    ERC20_ABI,
  );

  recordTx(req.user!.userId, "buy", contract, issuanceId, String(tokenAmount), txHash);
  res.json({ txHash, contract, issuanceId, tokens, tokenAmount: String(tokenAmount) });
});

// ─── Redeem ──────────────────────────────────────────────────────────────────

const RedeemSchema = z.object({
  contract:   z.enum(["GHBILL-91", "GHBILL-182", "GHBILL-364"]),
  issuanceId: z.number().int().positive(),
});

router.post("/redeem", requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = RedeemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const user = getUser(req.user!.userId);
  if (!user) { res.status(404).json({ error: "User not found" }); return; }

  const { contract, issuanceId } = parsed.data;
  const txHash = await redeemTokens(
    user.encrypted_private_key,
    contract,
    BigInt(issuanceId),
  );

  recordTx(req.user!.userId, "redeem", contract, issuanceId, "0", txHash);
  res.json({ txHash });
});

// ─── Early Redeem ─────────────────────────────────────────────────────────────

router.post("/early-redeem", requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = RedeemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const user = getUser(req.user!.userId);
  if (!user) { res.status(404).json({ error: "User not found" }); return; }

  const { contract, issuanceId } = parsed.data;
  const txHash = await earlyRedeemTokens(
    user.encrypted_private_key,
    contract,
    BigInt(issuanceId),
  );

  recordTx(req.user!.userId, "early_redeem", contract, issuanceId, "0", txHash);
  res.json({ txHash });
});

export default router;
