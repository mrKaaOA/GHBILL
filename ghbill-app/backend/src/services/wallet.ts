/**
 * Custodial wallet service.
 *
 * ⚠️  SECURITY NOTE: Private keys are encrypted with AES-256-GCM and stored in
 * SQLite. This is suitable for development and early-stage products. For
 * production, migrate to an HSM or cloud KMS (e.g., AWS KMS, GCP Cloud KMS).
 */
import crypto from "crypto";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const ALGORITHM = "aes-256-gcm";

function encryptionKey(): Buffer {
  const secret = process.env.ENCRYPTION_SECRET;
  if (!secret) throw new Error("ENCRYPTION_SECRET not set");
  // Accept a 64-char hex string (32 bytes) or any string we hash to 32 bytes
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    return Buffer.from(secret, "hex");
  }
  return crypto.createHash("sha256").update(secret).digest();
}

/** Encrypt a private key. Returns "iv:authTag:ciphertext" (all hex). */
export function encryptKey(privateKey: string): string {
  const key = encryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(privateKey, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return [iv.toString("hex"), authTag.toString("hex"), encrypted.toString("hex")].join(":");
}

/** Decrypt a private key stored as "iv:authTag:ciphertext". */
export function decryptKey(stored: string): string {
  const [ivHex, authTagHex, ciphertextHex] = stored.split(":");
  const key = encryptionKey();
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

/** Generate a new Ethereum wallet. Returns address + encrypted private key. */
export function generateWallet(): { address: string; encryptedKey: string } {
  const privateKey = generatePrivateKey();          // `0x${string}`
  const account   = privateKeyToAccount(privateKey);
  return {
    address: account.address,
    encryptedKey: encryptKey(privateKey),
  };
}
