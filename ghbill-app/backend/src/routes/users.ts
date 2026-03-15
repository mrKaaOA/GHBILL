import { Router, Response } from "express";
import db from "../db/db";
import { requireAuth, type AuthRequest } from "../middleware/auth";
import { getUserPortfolio, getUserBalance } from "../services/blockchain";

const router = Router();

router.get("/me", requireAuth, (req: AuthRequest, res: Response) => {
  const user = db
    .prepare("SELECT id, email, eth_address, kyc_tier, is_admin, created_at FROM users WHERE id = ?")
    .get(req.user!.userId) as
    | { id: number; email: string; eth_address: string; kyc_tier: number; is_admin: number; created_at: string }
    | undefined;

  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  res.json({
    id: user.id,
    email: user.email,
    address: user.eth_address,
    kycTier: user.kyc_tier,
    isAdmin: user.is_admin === 1,
    createdAt: user.created_at,
  });
});

router.get("/me/portfolio", requireAuth, async (req: AuthRequest, res: Response) => {
  const user = db
    .prepare("SELECT eth_address FROM users WHERE id = ?")
    .get(req.user!.userId) as { eth_address: string } | undefined;

  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  const portfolio = await getUserPortfolio(user.eth_address);

  res.json({
    GHBILL91:  portfolio.balances91.map(String),
    GHBILL182: portfolio.balances182.map(String),
    GHBILL364: portfolio.balances364.map(String),
  });
});

router.get("/me/balance/:contract/:id", requireAuth, async (req: AuthRequest, res: Response) => {
  const user = db
    .prepare("SELECT eth_address FROM users WHERE id = ?")
    .get(req.user!.userId) as { eth_address: string } | undefined;

  if (!user) { res.status(404).json({ error: "User not found" }); return; }

  const label = (req.params.contract as string).toUpperCase();
  const issuanceId = BigInt(req.params.id as string);
  const balance = await getUserBalance(label, user.eth_address, issuanceId);

  res.json({ balance: String(balance) });
});

router.get("/me/transactions", requireAuth, (req: AuthRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT id, type, contract, issuance_id, amount_units, tx_hash, status, created_at
       FROM transactions WHERE user_id = ? ORDER BY created_at DESC`
    )
    .all(req.user!.userId);

  res.json(rows);
});

export default router;
