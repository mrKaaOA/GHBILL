/**
 * Blockchain read/write helpers.
 * All reads use publicClient; writes require a walletClient.
 */
import { type WalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  publicClient,
  walletClientForKey,
  getAddresses,
  tokenAddressByLabel,
  abis,
  chain,
} from "../contracts/client";
import { decryptKey } from "./wallet";

// ─── Types mirroring on-chain structs ────────────────────────────────────────

export interface IssuanceData {
  id: bigint;
  ratePerAnnum: bigint;
  maturityDate: bigint;
  issuanceDate: bigint;
  faceValue: bigint;
  totalSupply: bigint;
  sold: bigint;
  active: boolean;
}

export interface IssuanceWithPrice extends IssuanceData {
  currentPrice: bigint;
  contract: string;
}

// ─── Reads ───────────────────────────────────────────────────────────────────

export async function getIssuance(
  contractLabel: string,
  issuanceId: bigint
): Promise<IssuanceData> {
  const address = tokenAddressByLabel(contractLabel);
  const result = await publicClient.readContract({
    address,
    abi: abis.token,
    functionName: "getIssuance",
    args: [issuanceId],
  });
  return result as IssuanceData;
}

export async function getCurrentPrice(
  contractLabel: string,
  issuanceId: bigint
): Promise<bigint> {
  const address = tokenAddressByLabel(contractLabel);
  const result = await publicClient.readContract({
    address,
    abi: abis.token,
    functionName: "currentPrice",
    args: [issuanceId],
  });
  return result as bigint;
}

export async function getIssuanceCount(contractLabel: string): Promise<bigint> {
  const address = tokenAddressByLabel(contractLabel);
  const result = await publicClient.readContract({
    address,
    abi: abis.token,
    functionName: "issuanceCount",
  });
  return result as bigint;
}

export async function getAllIssuances(): Promise<IssuanceWithPrice[]> {
  const labels = ["GHBILL-91", "GHBILL-182", "GHBILL-364"];

  // Fetch all issuance counts in parallel (one RPC call per contract)
  const counts = await Promise.all(labels.map(getIssuanceCount));

  // Build a flat list of [label, id] pairs for every issuance across all contracts
  const pairs: Array<[string, bigint]> = [];
  for (let c = 0; c < labels.length; c++) {
    for (let i = 1n; i <= counts[c]; i++) pairs.push([labels[c], i]);
  }

  // Fetch all issuance data in parallel
  const allIssuances = await Promise.all(
    pairs.map(([label, id]) => getIssuance(label, id))
  );

  // Filter inactive, then fetch prices only for active issuances — also in parallel
  const active = allIssuances
    .map((iss, idx) => ({ iss, label: pairs[idx][0], id: pairs[idx][1] }))
    .filter(({ iss }) => iss.active);

  const prices = await Promise.all(
    active.map(({ label, id }) => getCurrentPrice(label, id))
  );

  return active.map(({ iss, label }, idx) => ({
    ...iss,
    currentPrice: prices[idx],
    contract: label,
  }));
}

export async function getUserPortfolio(ethAddress: string): Promise<{
  balances91: bigint[];
  balances182: bigint[];
  balances364: bigint[];
}> {
  const { factory } = getAddresses();
  const [b91, b182, b364] = (await publicClient.readContract({
    address: factory,
    abi: abis.factory,
    functionName: "getUserPortfolio",
    args: [ethAddress as `0x${string}`],
  })) as [bigint[], bigint[], bigint[]];

  return { balances91: b91, balances182: b182, balances364: b364 };
}

export async function getUserBalance(
  contractLabel: string,
  ethAddress: string,
  issuanceId: bigint
): Promise<bigint> {
  const address = tokenAddressByLabel(contractLabel);
  const result = await publicClient.readContract({
    address,
    abi: abis.token,
    functionName: "getUserBalance",
    args: [ethAddress as `0x${string}`, issuanceId],
  });
  return result as bigint;
}

// ─── Writes ──────────────────────────────────────────────────────────────────


export async function buyTokens(
  encryptedKey: string,
  contractLabel: string,
  issuanceId: bigint,
  tokenAmount: bigint,    // Lamport units
  usdcAddress: `0x${string}`,
  usdcAbi: readonly unknown[],
): Promise<`0x${string}`> {
  const rawKey = decryptKey(encryptedKey) as `0x${string}`;
  const account = privateKeyToAccount(rawKey);
  const wc = walletClientForKey(rawKey);
  const tokenAddress = tokenAddressByLabel(contractLabel);

  // Compute cost: price * amount / SCALE
  const price = await getCurrentPrice(contractLabel, issuanceId);
  const SCALE = 1_000_000n;
  const cost = (price * tokenAmount) / SCALE;

  // 1. Approve USDC spend
  const { request: approveReq } = await publicClient.simulateContract({
    account,
    address: usdcAddress,
    abi: usdcAbi,
    functionName: "approve",
    args: [tokenAddress, cost],
  });
  await wc.writeContract(approveReq);

  // 2. Buy tokens
  const { request: buyReq } = await publicClient.simulateContract({
    account,
    address: tokenAddress,
    abi: abis.token,
    functionName: "buy",
    args: [issuanceId, tokenAmount],
  });
  return wc.writeContract(buyReq);
}

export async function redeemTokens(
  encryptedKey: string,
  contractLabel: string,
  issuanceId: bigint,
): Promise<`0x${string}`> {
  const rawKey = decryptKey(encryptedKey) as `0x${string}`;
  const account = privateKeyToAccount(rawKey);
  const wc = walletClientForKey(rawKey);
  const tokenAddress = tokenAddressByLabel(contractLabel);

  const { request } = await publicClient.simulateContract({
    account,
    address: tokenAddress,
    abi: abis.token,
    functionName: "redeem",
    args: [issuanceId],
  });
  return wc.writeContract(request);
}
//TODO: should be allow to redeem a certain amount before maturity? If so, need to add a function for that in the contract and here in the backend. Also need to decide if early redemption incurs a fee or reduced payout, and implement that logic on-chain and in the price calculation in the backend.
export async function earlyRedeemTokens(
  encryptedKey: string,
  contractLabel: string,
  issuanceId: bigint,
): Promise<`0x${string}`> {
  const rawKey = decryptKey(encryptedKey) as `0x${string}`;
  const account = privateKeyToAccount(rawKey);
  const wc = walletClientForKey(rawKey);
  const tokenAddress = tokenAddressByLabel(contractLabel);

  const { request } = await publicClient.simulateContract({
    account,
    address: tokenAddress,
    abi: abis.token,
    functionName: "requestEarlyRedemption",
    args: [issuanceId],
  });
  return wc.writeContract(request);
}

export async function adminAddToWhitelist(
  adminKey: `0x${string}`,
  userAddress: `0x${string}`,
  tier: number,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const { whitelist } = getAddresses();

  const { request } = await publicClient.simulateContract({
    account,
    address: whitelist,
    abi: abis.whitelist,
    functionName: "addToWhitelist",
    args: [userAddress, tier],
  });
  return wc.writeContract(request);
}

export async function adminRemoveFromWhitelist(
  adminKey: `0x${string}`,
  userAddress: `0x${string}`,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const { whitelist } = getAddresses();

  const { request } = await publicClient.simulateContract({
    account,
    address: whitelist,
    abi: abis.whitelist,
    functionName: "removeFromWhitelist",
    args: [userAddress],
  });
  return wc.writeContract(request);
}

export async function adminCreateIssuance(
  adminKey: `0x${string}`,
  contractLabel: string,
  ratePerAnnum: bigint,
  maturityDate: bigint,
  faceValue: bigint,
  totalSupply: bigint,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const tokenAddress = tokenAddressByLabel(contractLabel);

  const { request } = await publicClient.simulateContract({
    account,
    address: tokenAddress,
    abi: abis.token,
    functionName: "createIssuance",
    args: [ratePerAnnum, maturityDate, faceValue, totalSupply],
  });
  return wc.writeContract(request);
}

const ERC20_APPROVE_ABI = [{
  name: "approve",
  type: "function",
  inputs: [{ name: "spender", type: "address" }, { name: "amount", type: "uint256" }],
  outputs: [{ name: "", type: "bool" }],
  stateMutability: "nonpayable",
}] as const;

const MOCK_USDC_MINT_ABI = [{
  name: "mint",
  type: "function",
  inputs: [{ name: "to", type: "address" }, { name: "amount", type: "uint256" }],
  outputs: [],
  stateMutability: "nonpayable",
}] as const;

/**
 * Mint mock USDC to a user wallet (dev/testnet only — MockUSDC has no access control on mint).
 * Do NOT expose this on mainnet; real USDC cannot be minted this way.
 */
export async function mintUsdc(
  callerKey: `0x${string}`,
  toAddress: `0x${string}`,
  amountLamport: bigint,
): Promise<`0x${string}`> {
  const usdcAddress = process.env.USDC_ADDRESS as `0x${string}`;
  if (!usdcAddress) throw new Error("USDC_ADDRESS not set");

  const account = privateKeyToAccount(callerKey);
  const wc = walletClientForKey(callerKey);

  const { request } = await publicClient.simulateContract({
    account,
    address: usdcAddress,
    abi: MOCK_USDC_MINT_ABI,
    functionName: "mint",
    args: [toAddress, amountLamport],
  });
  return wc.writeContract(request);
}

export async function adminSettleIssuance(
  adminKey: `0x${string}`,
  contractLabel: string,
  issuanceId: bigint,
  amount: bigint,
  usdcAddress: `0x${string}`,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const tokenAddress = tokenAddressByLabel(contractLabel);

  // Approve USDC transfer to the token contract first
  const { request: approveReq } = await publicClient.simulateContract({
    account,
    address: usdcAddress,
    abi: ERC20_APPROVE_ABI,
    functionName: "approve",
    args: [tokenAddress, amount],
  });
  await wc.writeContract(approveReq);

  const { request } = await publicClient.simulateContract({
    account,
    address: tokenAddress,
    abi: abis.token,
    functionName: "settleIssuance",
    args: [issuanceId, amount],
  });
  return wc.writeContract(request);
}

// ─── Additional whitelist admin functions ─────────────────────────────────────

export async function adminBatchAddToWhitelist(
  adminKey: `0x${string}`,
  addresses: `0x${string}`[],
  tiers: number[],
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const { whitelist } = getAddresses();

  const { request } = await publicClient.simulateContract({
    account,
    address: whitelist,
    abi: abis.whitelist,
    functionName: "batchAddToWhitelist",
    args: [addresses, tiers],
  });
  return wc.writeContract(request);
}

export async function adminSetTierLimit(
  adminKey: `0x${string}`,
  tier: number,
  limitUsdc: bigint,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const { whitelist } = getAddresses();

  const { request } = await publicClient.simulateContract({
    account,
    address: whitelist,
    abi: abis.whitelist,
    functionName: "setTierLimit",
    args: [tier, limitUsdc],
  });
  return wc.writeContract(request);
}

export async function adminPauseWhitelist(adminKey: `0x${string}`): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const { whitelist } = getAddresses();

  const { request } = await publicClient.simulateContract({
    account, address: whitelist, abi: abis.whitelist, functionName: "pause",
  });
  return wc.writeContract(request);
}

export async function adminUnpauseWhitelist(adminKey: `0x${string}`): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const { whitelist } = getAddresses();

  const { request } = await publicClient.simulateContract({
    account, address: whitelist, abi: abis.whitelist, functionName: "unpause",
  });
  return wc.writeContract(request);
}

// ─── Whitelist reads ──────────────────────────────────────────────────────────

export async function getWhitelistStatus(ethAddress: `0x${string}`): Promise<{
  isWhitelisted: boolean;
  tier: number;
  investmentLimit: bigint;
}> {
  const { whitelist } = getAddresses();

  const [isWhitelisted, tier, investmentLimit] = await Promise.all([
    publicClient.readContract({ address: whitelist, abi: abis.whitelist, functionName: "isWhitelisted", args: [ethAddress] }),
    publicClient.readContract({ address: whitelist, abi: abis.whitelist, functionName: "getKycTier", args: [ethAddress] }),
    publicClient.readContract({ address: whitelist, abi: abis.whitelist, functionName: "getInvestmentLimit", args: [ethAddress] }),
  ]);

  return {
    isWhitelisted: isWhitelisted as boolean,
    tier: Number(tier),
    investmentLimit: investmentLimit as bigint,
  };
}

export async function getTierLimits(): Promise<{ tier1: bigint; tier2: bigint }> {
  const { whitelist } = getAddresses();

  const [tier1, tier2] = await Promise.all([
    publicClient.readContract({ address: whitelist, abi: abis.whitelist, functionName: "tierLimits", args: [1] }),
    publicClient.readContract({ address: whitelist, abi: abis.whitelist, functionName: "tierLimits", args: [2] }),
  ]);

  return { tier1: tier1 as bigint, tier2: tier2 as bigint };
}

export async function getSettlementPool(
  contractLabel: string,
  issuanceId: bigint,
): Promise<bigint> {
  const address = tokenAddressByLabel(contractLabel);
  const result = await publicClient.readContract({
    address,
    abi: abis.token,
    functionName: "getSettlementPool",
    args: [issuanceId],
  });
  return result as bigint;
}

export async function fundWallet(
  funderKey: `0x${string}`,
  toAddress: `0x${string}`,
  amountWei: bigint,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(funderKey);
  const wc = walletClientForKey(funderKey);
  return wc.sendTransaction({ account, to: toAddress, value: amountWei, chain });
}

export async function adminDeactivateIssuance(
  adminKey: `0x${string}`,
  contractLabel: string,
  issuanceId: bigint,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const tokenAddress = tokenAddressByLabel(contractLabel);

  const { request } = await publicClient.simulateContract({
    account,
    address: tokenAddress,
    abi: abis.token,
    functionName: "deactivateIssuance",
    args: [issuanceId],
  });
  return wc.writeContract(request);
}

export async function adminSetEarlyRedemptionPenalty(
  adminKey: `0x${string}`,
  contractLabel: string,
  penaltyBps: bigint,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const tokenAddress = tokenAddressByLabel(contractLabel);

  const { request } = await publicClient.simulateContract({
    account,
    address: tokenAddress,
    abi: abis.token,
    functionName: "setEarlyRedemptionPenalty",
    args: [penaltyBps],
  });
  return wc.writeContract(request);
}

export async function adminSetPlatformSpread(
  adminKey: `0x${string}`,
  contractLabel: string,
  spreadBps: bigint,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const tokenAddress = tokenAddressByLabel(contractLabel);

  const { request } = await publicClient.simulateContract({
    account,
    address: tokenAddress,
    abi: abis.token,
    functionName: "setPlatformSpread",
    args: [spreadBps],
  });
  return wc.writeContract(request);
}

export async function adminWithdrawRevenue(
  adminKey: `0x${string}`,
  contractLabel: string,
  toAddress: `0x${string}`,
  amount: bigint,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const tokenAddress = tokenAddressByLabel(contractLabel);

  const { request } = await publicClient.simulateContract({
    account,
    address: tokenAddress,
    abi: abis.token,
    functionName: "withdrawRevenue",
    args: [toAddress, amount],
  });
  return wc.writeContract(request);
}

export async function adminPauseToken(
  adminKey: `0x${string}`,
  contractLabel: string,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const tokenAddress = tokenAddressByLabel(contractLabel);

  const { request } = await publicClient.simulateContract({
    account, address: tokenAddress, abi: abis.token, functionName: "pause",
  });
  return wc.writeContract(request);
}

export async function adminUnpauseToken(
  adminKey: `0x${string}`,
  contractLabel: string,
): Promise<`0x${string}`> {
  const account = privateKeyToAccount(adminKey);
  const wc = walletClientForKey(adminKey);
  const tokenAddress = tokenAddressByLabel(contractLabel);

  const { request } = await publicClient.simulateContract({
    account, address: tokenAddress, abi: abis.token, functionName: "unpause",
  });
  return wc.writeContract(request);
}
