import { Router, Request, Response } from "express";
import { z } from "zod";
import db from "../db/db";
import { generateWallet } from "../services/wallet";
import { hashPassword, verifyPassword, signToken } from "../services/auth";
import { fundWallet, mintUsdc } from "../services/blockchain";

const router = Router();

const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

router.post("/register", async (req: Request, res: Response) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { email, password } = parsed.data;

  const existing = db
    .prepare("SELECT id FROM users WHERE email = ?")
    .get(email);
  if (existing) {
    res.status(409).json({ error: "Email already registered" });
    return;
  }

  const passwordHash = await hashPassword(password);
  const { address, encryptedKey } = generateWallet();

  const result = db
    .prepare(
      `INSERT INTO users (email, password_hash, eth_address, encrypted_private_key)
       VALUES (?, ?, ?, ?)`
    )
    .run(email, passwordHash, address, encryptedKey);

  const userId = result.lastInsertRowid as number;

  // Seed new wallet with ETH (for gas) and USDC (for purchases). Fire-and-forget.
  const adminKey = process.env.ADMIN_PRIVATE_KEY as `0x${string}` | undefined;
  if (adminKey) {
    fundWallet(adminKey, address as `0x${string}`, 10_000_000_000_000_000n).catch((e) =>
      console.warn(`[warn] Failed to fund ETH to wallet ${address}:`, e.message)
    );
    // Mint 10,000 USDC (10_000 * 1e6 lamport) for testing
    mintUsdc(adminKey, address as `0x${string}`, 10_000_000_000n).catch((e) =>
      console.warn(`[warn] Failed to mint USDC to wallet ${address}:`, e.message)
    );
  }

  const token = signToken({ userId, email, isAdmin: false });

  res
    .cookie("token", token, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000,
    })
    .status(201)
    .json({ id: userId, email, address, kycTier: 0 });
});

router.post("/login", async (req: Request, res: Response) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { email, password } = parsed.data;

  const user = db
    .prepare("SELECT id, password_hash, is_admin, eth_address, kyc_tier FROM users WHERE email = ?")
    .get(email) as
    | { id: number; password_hash: string; is_admin: number; eth_address: string; kyc_tier: number }
    | undefined;

  if (!user || !(await verifyPassword(password, user.password_hash))) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  const token = signToken({
    userId: user.id,
    email,
    isAdmin: user.is_admin === 1,
  });

  res
    .cookie("token", token, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000,
    })
    .json({ id: user.id, email, address: user.eth_address, kycTier: user.kyc_tier });
});

router.post("/logout", (_req: Request, res: Response) => {
  res.clearCookie("token").json({ ok: true });
});

export default router;
