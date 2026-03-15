import {
  createPublicClient,
  createWalletClient,
  http,
  type PublicClient,
  type WalletClient,
  type Chain,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base, baseSepolia, anvil } from "viem/chains";
import factoryAbi from "./abis/GHBillFactory.json";
import tokenAbi from "./abis/GHBillToken.json";
import whitelistAbi from "./abis/GHBillWhitelist.json";

export { factoryAbi, tokenAbi, whitelistAbi };

function requireEnv(name: string): string {
  const val = process.env[name];
  if (!val) throw new Error(`Missing env var: ${name}`);
  return val;
}

function resolveChain(): Chain {
  const url = process.env.RPC_URL ?? "http://127.0.0.1:8545";
  if (url.includes("127.0.0.1") || url.includes("localhost")) return anvil;
  if (url.includes("sepolia")) return baseSepolia;
  return base;
}

export const chain = resolveChain();

export const publicClient: PublicClient = createPublicClient({
  chain,
  transport: http(process.env.RPC_URL ?? "http://127.0.0.1:8545"),
});

export function getAddresses() {
  return {
    factory:   requireEnv("FACTORY_ADDRESS")   as `0x${string}`,
    ghbill91:  requireEnv("GHBILL91_ADDRESS")  as `0x${string}`,
    ghbill182: requireEnv("GHBILL182_ADDRESS") as `0x${string}`,
    ghbill364: requireEnv("GHBILL364_ADDRESS") as `0x${string}`,
    whitelist: requireEnv("WHITELIST_ADDRESS") as `0x${string}`,
  };
}

/** Create a wallet client for a given hex private key */
export function walletClientForKey(privateKey: `0x${string}`): WalletClient {
  const account = privateKeyToAccount(privateKey);
  return createWalletClient({
    account,
    chain,
    transport: http(process.env.RPC_URL ?? "http://127.0.0.1:8545"),
  });
}

/** Admin wallet client — used for KYC and issuance management */
export function adminWalletClient(): WalletClient {
  const key = requireEnv("ADMIN_PRIVATE_KEY") as `0x${string}`;
  return walletClientForKey(key);
}

export function tokenAddressByLabel(label: string): `0x${string}` {
  const { ghbill91, ghbill182, ghbill364 } = getAddresses();
  if (label === "GHBILL-91")  return ghbill91;
  if (label === "GHBILL-182") return ghbill182;
  if (label === "GHBILL-364") return ghbill364;
  throw new Error(`Unknown contract label: ${label}`);
}

// Re-export typed ABIs for convenience
export const abis = { factory: factoryAbi, token: tokenAbi, whitelist: whitelistAbi } as const;
