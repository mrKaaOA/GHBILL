import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useMe } from "../hooks/useAuth";
import { api } from "../api/client";

interface AdminUser {
  id: number;
  email: string;
  eth_address: string;
  kyc_tier: number;
  is_admin: number;
  created_at: string;
}

interface TierLimits { tier1: string; tier2: string; }

function TxResult({ hash, error }: { hash: string | null; error: string | null }) {
  if (error) return <p className="text-xs text-red-500 mt-2">{error}</p>;
  if (hash) return <p className="text-xs text-green-700 font-mono mt-2 break-all">✓ Tx: {hash}</p>;
  return null;
}

export default function Admin() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const qc = useQueryClient();

  // ── Issuance form state
  const [issContract, setIssContract] = useState<"GHBILL-91" | "GHBILL-182" | "GHBILL-364">("GHBILL-91");
  const [rate, setRate] = useState("2550");
  const [maturityDays, setMaturityDays] = useState("91");
  const [totalSupply, setTotalSupply] = useState("100000");
  const [issuanceTx, setIssuanceTx] = useState<string | null>(null);
  const [issuanceError, setIssuanceError] = useState<string | null>(null);

  // ── Batch whitelist state (one address/tier per line)
  const [batchInput, setBatchInput] = useState("");
  const [batchTier, setBatchTier] = useState<1 | 2>(2);
  const [batchTx, setBatchTx] = useState<string | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

  // ── Address lookup state
  const [lookupAddress, setLookupAddress] = useState("");
  const [lookupResult, setLookupResult] = useState<{ isWhitelisted: boolean; tier: number; investmentLimit: string } | null>(null);

  // ── Tier limit form state
  const [limitTier, setLimitTier] = useState<1 | 2>(1);
  const [limitValue, setLimitValue] = useState("10000");
  const [limitTx, setLimitTx] = useState<string | null>(null);
  const [limitError, setLimitError] = useState<string | null>(null);

  // ── Whitelist pause state
  const [pauseTx, setPauseTx] = useState<string | null>(null);

  // ── Settle state
  const [settleContract, setSettleContract] = useState<"GHBILL-91" | "GHBILL-182" | "GHBILL-364">("GHBILL-91");
  const [settleIssuanceId, setSettleIssuanceId] = useState("1");
  const [settleAmount, setSettleAmount] = useState("100000");
  const [settleTx, setSettleTx] = useState<string | null>(null);
  const [settleError, setSettleError] = useState<string | null>(null);

  // ── Deactivate state
  const [deactivateContract, setDeactivateContract] = useState<"GHBILL-91" | "GHBILL-182" | "GHBILL-364">("GHBILL-91");
  const [deactivateId, setDeactivateId] = useState("1");
  const [deactivateTx, setDeactivateTx] = useState<string | null>(null);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);

  // ── Token settings state
  const [settingsContract, setSettingsContract] = useState<"GHBILL-91" | "GHBILL-182" | "GHBILL-364">("GHBILL-91");
  const [penaltyBps, setPenaltyBps] = useState("500");
  const [spreadBps, setSpreadBps] = useState("50");
  const [penaltyTx, setPenaltyTx] = useState<string | null>(null);
  const [penaltyError, setPenaltyError] = useState<string | null>(null);
  const [spreadTx, setSpreadTx] = useState<string | null>(null);
  const [spreadError, setSpreadError] = useState<string | null>(null);

  // ── Token pause state
  const [tokenPauseContract, setTokenPauseContract] = useState<"GHBILL-91" | "GHBILL-182" | "GHBILL-364">("GHBILL-91");
  const [tokenPauseTx, setTokenPauseTx] = useState<string | null>(null);

  // ── Revenue withdrawal state
  const [withdrawContract, setWithdrawContract] = useState<"GHBILL-91" | "GHBILL-182" | "GHBILL-364">("GHBILL-91");
  const [withdrawTo, setWithdrawTo] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("1000");
  const [withdrawTx, setWithdrawTx] = useState<string | null>(null);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);

  // ── Mint USDC state
  const [mintAddress, setMintAddress] = useState("");
  const [mintAmount, setMintAmount] = useState("10000");
  const [mintTx, setMintTx] = useState<string | null>(null);
  const [mintError, setMintError] = useState<string | null>(null);

  // ── Queries
  const { data: users } = useQuery({
    queryKey: ["admin", "users"],
    queryFn: () => api.get<AdminUser[]>("/api/admin/users"),
    enabled: !!me?.isAdmin,
  });

  const { data: tierLimits, refetch: refetchLimits } = useQuery({
    queryKey: ["admin", "tier-limits"],
    queryFn: () => api.get<TierLimits>("/api/admin/tier-limits"),
    enabled: !!me?.isAdmin,
  });

  // ── Mutations
  const whitelist = useMutation({
    mutationFn: ({ userId, tier }: { userId: number; tier: 1 | 2 }) =>
      api.post<{ txHash: string }>("/api/admin/whitelist", { userId, tier }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "users"] }),
  });

  const removeWhitelist = useMutation({
    mutationFn: (address: string) =>
      api.delete<{ txHash: string }>(`/api/admin/whitelist/${address}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "users"] }),
  });

  const createIssuance = useMutation({
    mutationFn: () => {
      const maturityDate = Math.floor(Date.now() / 1000) + Number(maturityDays) * 86400;
      const supplyLamport = String(BigInt(totalSupply) * 1_000_000n);
      return api.post<{ txHash: string }>("/api/admin/issuances", {
        contract: issContract, ratePerAnnum: Number(rate),
        maturityDate, faceValue: "1000000", totalSupply: supplyLamport,
      });
    },
    onSuccess: (data) => { setIssuanceTx(data.txHash); qc.invalidateQueries({ queryKey: ["issuances"] }); },
    onError: (e: Error) => setIssuanceError(e.message),
  });

  const batchWhitelist = useMutation({
    mutationFn: () => {
      const addresses = batchInput
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.startsWith("0x"));
      const entries = addresses.map((address) => ({ address, tier: batchTier }));
      return api.post<{ txHash: string; count: number }>("/api/admin/whitelist/batch", { entries });
    },
    onSuccess: (data) => {
      setBatchTx(data.txHash);
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (e: Error) => setBatchError(e.message),
  });

  const setTierLimit = useMutation({
    mutationFn: () =>
      api.put<{ txHash: string }>("/api/admin/tier-limits", { tier: limitTier, limit: limitValue }),
    onSuccess: (data) => { setLimitTx(data.txHash); refetchLimits(); },
    onError: (e: Error) => setLimitError(e.message),
  });

  const pause = useMutation({
    mutationFn: () => api.post<{ txHash: string }>("/api/admin/whitelist/pause", {}),
    onSuccess: (data) => setPauseTx(data.txHash),
  });

  const unpause = useMutation({
    mutationFn: () => api.post<{ txHash: string }>("/api/admin/whitelist/unpause", {}),
    onSuccess: (data) => setPauseTx(data.txHash),
  });

  const settle = useMutation({
    mutationFn: () => {
      const amountLamport = String(BigInt(settleAmount) * 1_000_000n);
      return api.post<{ txHash: string }>("/api/admin/settle", {
        contract: settleContract, issuanceId: Number(settleIssuanceId), amount: amountLamport,
      });
    },
    onSuccess: (data) => setSettleTx(data.txHash),
    onError: (e: Error) => setSettleError(e.message),
  });

  const deactivate = useMutation({
    mutationFn: () =>
      api.post<{ txHash: string }>("/api/admin/issuances/deactivate", {
        contract: deactivateContract, issuanceId: Number(deactivateId),
      }),
    onSuccess: (data) => { setDeactivateTx(data.txHash); qc.invalidateQueries({ queryKey: ["issuances"] }); },
    onError: (e: Error) => setDeactivateError(e.message),
  });

  const setPenalty = useMutation({
    mutationFn: () =>
      api.put<{ txHash: string }>("/api/admin/issuances/penalty", {
        contract: settingsContract, penaltyBps: Number(penaltyBps),
      }),
    onSuccess: (data) => setPenaltyTx(data.txHash),
    onError: (e: Error) => setPenaltyError(e.message),
  });

  const setSpread = useMutation({
    mutationFn: () =>
      api.put<{ txHash: string }>("/api/admin/issuances/spread", {
        contract: settingsContract, spreadBps: Number(spreadBps),
      }),
    onSuccess: (data) => setSpreadTx(data.txHash),
    onError: (e: Error) => setSpreadError(e.message),
  });

  const pauseToken = useMutation({
    mutationFn: () => api.post<{ txHash: string }>("/api/admin/issuances/pause", { contract: tokenPauseContract }),
    onSuccess: (data) => setTokenPauseTx(data.txHash),
  });

  const unpauseToken = useMutation({
    mutationFn: () => api.post<{ txHash: string }>("/api/admin/issuances/unpause", { contract: tokenPauseContract }),
    onSuccess: (data) => setTokenPauseTx(data.txHash),
  });

  const withdrawRevenue = useMutation({
    mutationFn: () => {
      const amountLamport = String(BigInt(withdrawAmount) * 1_000_000n);
      return api.post<{ txHash: string }>("/api/admin/issuances/withdraw", {
        contract: withdrawContract, to: withdrawTo, amount: amountLamport,
      });
    },
    onSuccess: (data) => setWithdrawTx(data.txHash),
    onError: (e: Error) => setWithdrawError(e.message),
  });

  const mintUsdc = useMutation({
    mutationFn: ({ address, amount }: { address?: string; userId?: number; amount: string }) =>
      api.post<{ txHash: string }>("/api/admin/mint-usdc", { address, amount }),
    onSuccess: (data) => { setMintTx(data.txHash); setMintError(null); },
    onError: (e: Error) => setMintError(e.message),
  });

  const lookupStatus = async () => {
    if (!lookupAddress.startsWith("0x")) return;
    const result = await api.get<{ isWhitelisted: boolean; tier: number; investmentLimit: string }>(
      `/api/admin/whitelist/${lookupAddress}`
    );
    setLookupResult(result);
  };

  if (!me) { navigate("/login"); return null; }
  if (!me.isAdmin) { navigate("/dashboard"); return null; }

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold text-gray-900">Admin</h1>

      {/* ── User KYC Table ───────────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6">
        <h2 className="text-base font-medium text-gray-800 mb-4">User KYC Management</h2>
        {!users ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Email</th>
                <th className="px-3 py-2 text-left">Address</th>
                <th className="px-3 py-2 text-center">KYC Tier</th>
                <th className="px-3 py-2 text-center">KYC Actions</th>
                <th className="px-3 py-2 text-center">Funds</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-3 py-2">{u.email}</td>
                  <td className="px-3 py-2 font-mono text-xs text-gray-500">
                    {u.eth_address.slice(0, 10)}…
                  </td>
                  <td className="px-3 py-2 text-center">
                    {u.kyc_tier === 0 ? (
                      <span className="text-gray-400">Unverified</span>
                    ) : (
                      <span className="text-green-700 font-medium">Tier {u.kyc_tier}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-center">
                    <div className="flex gap-2 justify-center">
                      <button
                        onClick={() => whitelist.mutate({ userId: u.id, tier: 1 })}
                        className="text-xs bg-blue-50 text-blue-700 px-2 py-1 rounded hover:bg-blue-100"
                      >
                        Tier 1
                      </button>
                      <button
                        onClick={() => whitelist.mutate({ userId: u.id, tier: 2 })}
                        className="text-xs bg-green-50 text-green-700 px-2 py-1 rounded hover:bg-green-100"
                      >
                        Tier 2
                      </button>
                      {u.kyc_tier > 0 && (
                        <button
                          onClick={() => removeWhitelist.mutate(u.eth_address)}
                          className="text-xs bg-red-50 text-red-700 px-2 py-1 rounded hover:bg-red-100"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <button
                      onClick={() => mintUsdc.mutate({ address: u.eth_address, amount: "10000" })}
                      disabled={mintUsdc.isPending}
                      className="text-xs bg-purple-50 text-purple-700 px-2 py-1 rounded hover:bg-purple-100 disabled:opacity-50"
                    >
                      +$10k USDC
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* ── Batch Whitelist ──────────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6">
        <h2 className="text-base font-medium text-gray-800 mb-1">Batch Whitelist</h2>
        <p className="text-xs text-gray-500 mb-4">Paste one wallet address per line. All will be assigned the same tier.</p>
        <textarea
          value={batchInput}
          onChange={(e) => setBatchInput(e.target.value)}
          rows={5}
          placeholder={"0xabc...\n0xdef...\n0x123..."}
          className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-green-500"
        />
        <div className="flex items-center gap-4 mt-3">
          <div className="flex items-center gap-2">
            <label className="text-sm text-gray-600">Tier</label>
            <select
              value={batchTier}
              onChange={(e) => setBatchTier(Number(e.target.value) as 1 | 2)}
              className="border border-gray-300 rounded-md px-2 py-1 text-sm"
            >
              <option value={1}>Tier 1 — Basic ($10k limit)</option>
              <option value={2}>Tier 2 — Enhanced ($100k limit)</option>
            </select>
          </div>
          <button
            onClick={() => batchWhitelist.mutate()}
            disabled={batchWhitelist.isPending || !batchInput.trim()}
            className="bg-green-600 text-white px-4 py-1.5 rounded-md text-sm font-medium hover:bg-green-700 disabled:opacity-50"
          >
            {batchWhitelist.isPending ? "Submitting…" : "Whitelist All"}
          </button>
        </div>
        <TxResult hash={batchTx} error={batchError} />
      </section>

      {/* ── Address Lookup ───────────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6">
        <h2 className="text-base font-medium text-gray-800 mb-4">Address Lookup</h2>
        <div className="flex gap-2">
          <input
            type="text"
            value={lookupAddress}
            onChange={(e) => { setLookupAddress(e.target.value); setLookupResult(null); }}
            placeholder="0x..."
            className="flex-1 border border-gray-300 rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-green-500"
          />
          <button
            onClick={lookupStatus}
            disabled={!lookupAddress.startsWith("0x")}
            className="bg-gray-800 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-gray-700 disabled:opacity-50"
          >
            Check
          </button>
        </div>
        {lookupResult && (
          <div className="mt-3 bg-gray-50 rounded-lg px-4 py-3 text-sm grid grid-cols-3 gap-2">
            <div>
              <p className="text-gray-500 text-xs">Status</p>
              <p className={lookupResult.isWhitelisted ? "text-green-700 font-medium" : "text-red-600 font-medium"}>
                {lookupResult.isWhitelisted ? "Whitelisted" : "Not whitelisted"}
              </p>
            </div>
            <div>
              <p className="text-gray-500 text-xs">KYC Tier</p>
              <p className="font-medium">{lookupResult.tier === 0 ? "None" : `Tier ${lookupResult.tier}`}</p>
            </div>
            <div>
              <p className="text-gray-500 text-xs">Investment Limit</p>
              <p className="font-medium">
                ${(Number(lookupResult.investmentLimit) / 1e6).toLocaleString()}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* ── Tier Limits ──────────────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6">
        <h2 className="text-base font-medium text-gray-800 mb-1">Investment Tier Limits</h2>
        {tierLimits && (
          <p className="text-xs text-gray-500 mb-4">
            Current: Tier 1 = ${(Number(tierLimits.tier1) / 1e6).toLocaleString()} ·
            Tier 2 = ${(Number(tierLimits.tier2) / 1e6).toLocaleString()}
          </p>
        )}
        <div className="flex gap-3 items-end">
          <div>
            <label className="block text-sm text-gray-600 mb-1">Tier</label>
            <select
              value={limitTier}
              onChange={(e) => setLimitTier(Number(e.target.value) as 1 | 2)}
              className="border border-gray-300 rounded-md px-3 py-2 text-sm"
            >
              <option value={1}>Tier 1</option>
              <option value={2}>Tier 2</option>
            </select>
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">New limit (USD)</label>
            <input
              type="number"
              value={limitValue}
              onChange={(e) => setLimitValue(e.target.value)}
              className="border border-gray-300 rounded-md px-3 py-2 text-sm w-36"
            />
          </div>
          <button
            onClick={() => setTierLimit.mutate()}
            disabled={setTierLimit.isPending}
            className="bg-green-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-green-700 disabled:opacity-50"
          >
            {setTierLimit.isPending ? "Updating…" : "Update Limit"}
          </button>
        </div>
        <TxResult hash={limitTx} error={limitError} />
      </section>

      {/* ── Emergency Controls ───────────────────────────────────── */}
      <section className="bg-white border border-red-100 rounded-xl p-6">
        <h2 className="text-base font-medium text-red-700 mb-1">Emergency Controls</h2>
        <p className="text-xs text-gray-500 mb-4">
          Pausing the whitelist prevents any new KYC registrations. Existing whitelisted users are unaffected.
        </p>
        <div className="flex gap-3">
          <button
            onClick={() => pause.mutate()}
            disabled={pause.isPending}
            className="bg-red-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-red-700 disabled:opacity-50"
          >
            {pause.isPending ? "Pausing…" : "Pause Whitelist"}
          </button>
          <button
            onClick={() => unpause.mutate()}
            disabled={unpause.isPending}
            className="bg-gray-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-gray-700 disabled:opacity-50"
          >
            {unpause.isPending ? "Unpausing…" : "Unpause Whitelist"}
          </button>
        </div>
        {pauseTx && <p className="text-xs text-green-700 font-mono mt-2 break-all">✓ Tx: {pauseTx}</p>}
      </section>

      {/* ── Settle Issuance ──────────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6">
        <h2 className="text-base font-medium text-gray-800 mb-1">Settle Issuance</h2>
        <p className="text-xs text-gray-500 mb-4">
          Transfer USDC into the token contract so holders can redeem at face value.
        </p>
        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className="block text-sm text-gray-600 mb-1">Contract</label>
            <select
              value={settleContract}
              onChange={(e) => setSettleContract(e.target.value as typeof settleContract)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            >
              <option>GHBILL-91</option>
              <option>GHBILL-182</option>
              <option>GHBILL-364</option>
            </select>
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Issuance ID</label>
            <input
              type="number" min="1" value={settleIssuanceId}
              onChange={(e) => setSettleIssuanceId(e.target.value)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Amount (USDC whole units)</label>
            <input
              type="number" min="1" value={settleAmount}
              onChange={(e) => setSettleAmount(e.target.value)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            />
          </div>
        </div>
        <TxResult hash={settleTx} error={settleError} />
        <button
          onClick={() => settle.mutate()}
          disabled={settle.isPending}
          className="mt-4 bg-blue-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
        >
          {settle.isPending ? "Settling…" : "Settle Issuance"}
        </button>
      </section>

      {/* ── Deactivate Issuance ───────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6">
        <h2 className="text-base font-medium text-gray-800 mb-1">Deactivate Issuance</h2>
        <p className="text-xs text-gray-500 mb-4">
          Stops new purchases for a specific issuance. Cannot be undone.
        </p>
        <div className="flex gap-4 items-end">
          <div>
            <label className="block text-sm text-gray-600 mb-1">Contract</label>
            <select
              value={deactivateContract}
              onChange={(e) => setDeactivateContract(e.target.value as typeof deactivateContract)}
              className="border border-gray-300 rounded-md px-3 py-2 text-sm"
            >
              <option>GHBILL-91</option>
              <option>GHBILL-182</option>
              <option>GHBILL-364</option>
            </select>
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Issuance ID</label>
            <input
              type="number" min="1" value={deactivateId}
              onChange={(e) => setDeactivateId(e.target.value)}
              className="border border-gray-300 rounded-md px-3 py-2 text-sm w-24"
            />
          </div>
          <button
            onClick={() => deactivate.mutate()}
            disabled={deactivate.isPending}
            className="bg-red-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-red-700 disabled:opacity-50"
          >
            {deactivate.isPending ? "Deactivating…" : "Deactivate"}
          </button>
        </div>
        <TxResult hash={deactivateTx} error={deactivateError} />
      </section>

      {/* ── Token Settings ────────────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6">
        <h2 className="text-base font-medium text-gray-800 mb-1">Token Settings</h2>
        <p className="text-xs text-gray-500 mb-4">
          Configure early redemption penalty and platform spread per contract (in basis points).
        </p>
        <div className="mb-3">
          <label className="block text-sm text-gray-600 mb-1">Contract</label>
          <select
            value={settingsContract}
            onChange={(e) => setSettingsContract(e.target.value as typeof settingsContract)}
            className="border border-gray-300 rounded-md px-3 py-2 text-sm"
          >
            <option>GHBILL-91</option>
            <option>GHBILL-182</option>
            <option>GHBILL-364</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-6">
          <div>
            <label className="block text-sm text-gray-600 mb-1">
              Early Redemption Penalty (bps, e.g. 500 = 5%)
            </label>
            <div className="flex gap-2">
              <input
                type="number" min="0" max="10000" value={penaltyBps}
                onChange={(e) => setPenaltyBps(e.target.value)}
                className="flex-1 border border-gray-300 rounded-md px-3 py-2 text-sm"
              />
              <button
                onClick={() => setPenalty.mutate()}
                disabled={setPenalty.isPending}
                className="bg-green-600 text-white px-3 py-2 rounded-md text-sm hover:bg-green-700 disabled:opacity-50"
              >
                {setPenalty.isPending ? "…" : "Set"}
              </button>
            </div>
            <TxResult hash={penaltyTx} error={penaltyError} />
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">
              Platform Spread (bps, e.g. 50 = 0.5%)
            </label>
            <div className="flex gap-2">
              <input
                type="number" min="0" max="10000" value={spreadBps}
                onChange={(e) => setSpreadBps(e.target.value)}
                className="flex-1 border border-gray-300 rounded-md px-3 py-2 text-sm"
              />
              <button
                onClick={() => setSpread.mutate()}
                disabled={setSpread.isPending}
                className="bg-green-600 text-white px-3 py-2 rounded-md text-sm hover:bg-green-700 disabled:opacity-50"
              >
                {setSpread.isPending ? "…" : "Set"}
              </button>
            </div>
            <TxResult hash={spreadTx} error={spreadError} />
          </div>
        </div>
      </section>

      {/* ── Token Pause / Unpause ─────────────────────────────────── */}
      <section className="bg-white border border-orange-100 rounded-xl p-6">
        <h2 className="text-base font-medium text-orange-700 mb-1">Token Contract Controls</h2>
        <p className="text-xs text-gray-500 mb-4">
          Pausing a token contract halts all buys, transfers, and redemptions for that contract.
        </p>
        <div className="flex gap-3 items-center flex-wrap">
          <select
            value={tokenPauseContract}
            onChange={(e) => setTokenPauseContract(e.target.value as typeof tokenPauseContract)}
            className="border border-gray-300 rounded-md px-3 py-2 text-sm"
          >
            <option>GHBILL-91</option>
            <option>GHBILL-182</option>
            <option>GHBILL-364</option>
          </select>
          <button
            onClick={() => pauseToken.mutate()}
            disabled={pauseToken.isPending}
            className="bg-red-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-red-700 disabled:opacity-50"
          >
            {pauseToken.isPending ? "Pausing…" : "Pause Contract"}
          </button>
          <button
            onClick={() => unpauseToken.mutate()}
            disabled={unpauseToken.isPending}
            className="bg-gray-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-gray-700 disabled:opacity-50"
          >
            {unpauseToken.isPending ? "Unpausing…" : "Unpause Contract"}
          </button>
        </div>
        {tokenPauseTx && <p className="text-xs text-green-700 font-mono mt-2 break-all">✓ Tx: {tokenPauseTx}</p>}
      </section>

      {/* ── Revenue Withdrawal ────────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6">
        <h2 className="text-base font-medium text-gray-800 mb-1">Withdraw Revenue</h2>
        <p className="text-xs text-gray-500 mb-4">
          Withdraw platform spread revenue accumulated in a token contract.
        </p>
        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className="block text-sm text-gray-600 mb-1">Contract</label>
            <select
              value={withdrawContract}
              onChange={(e) => setWithdrawContract(e.target.value as typeof withdrawContract)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            >
              <option>GHBILL-91</option>
              <option>GHBILL-182</option>
              <option>GHBILL-364</option>
            </select>
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Recipient address</label>
            <input
              type="text" value={withdrawTo} placeholder="0x..."
              onChange={(e) => setWithdrawTo(e.target.value)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Amount (USDC whole units)</label>
            <input
              type="number" min="1" value={withdrawAmount}
              onChange={(e) => setWithdrawAmount(e.target.value)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            />
          </div>
        </div>
        <TxResult hash={withdrawTx} error={withdrawError} />
        <button
          onClick={() => withdrawRevenue.mutate()}
          disabled={withdrawRevenue.isPending || !withdrawTo.startsWith("0x")}
          className="mt-4 bg-gray-800 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-gray-700 disabled:opacity-50"
        >
          {withdrawRevenue.isPending ? "Withdrawing…" : "Withdraw"}
        </button>
      </section>

      {/* ── Mint Test USDC ───────────────────────────────────────── */}
      <section className="bg-white border border-purple-100 rounded-xl p-6">
        <h2 className="text-base font-medium text-purple-800 mb-1">Mint Test USDC</h2>
        <p className="text-xs text-gray-500 mb-4">
          Dev/testnet only — mint mock USDC to any wallet address.
        </p>
        <div className="flex gap-3 items-end">
          <div className="flex-1">
            <label className="block text-sm text-gray-600 mb-1">Wallet address</label>
            <input
              type="text" value={mintAddress} placeholder="0x..."
              onChange={(e) => setMintAddress(e.target.value)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
            />
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Amount (USDC)</label>
            <input
              type="number" min="1" value={mintAmount}
              onChange={(e) => setMintAmount(e.target.value)}
              className="w-32 border border-gray-300 rounded-md px-3 py-2 text-sm"
            />
          </div>
          <button
            onClick={() => mintUsdc.mutate({ address: mintAddress, amount: mintAmount })}
            disabled={mintUsdc.isPending || !mintAddress.startsWith("0x")}
            className="bg-purple-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-purple-700 disabled:opacity-50"
          >
            {mintUsdc.isPending ? "Minting…" : "Mint USDC"}
          </button>
        </div>
        <TxResult hash={mintTx} error={mintError} />
      </section>

      {/* ── Create Issuance ──────────────────────────────────────── */}
      <section className="bg-white border border-gray-200 rounded-xl p-6">
        <h2 className="text-base font-medium text-gray-800 mb-4">Create Issuance</h2>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-gray-600 mb-1">Contract</label>
            <select
              value={issContract}
              onChange={(e) => setIssContract(e.target.value as typeof issContract)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            >
              <option>GHBILL-91</option>
              <option>GHBILL-182</option>
              <option>GHBILL-364</option>
            </select>
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Rate (basis points × 100, e.g. 2550 = 25.50%)</label>
            <input
              type="number"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Maturity (days from now)</label>
            <input
              type="number"
              value={maturityDays}
              onChange={(e) => setMaturityDays(e.target.value)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Total supply (whole tokens)</label>
            <input
              type="number"
              value={totalSupply}
              onChange={(e) => setTotalSupply(e.target.value)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            />
          </div>
        </div>
        <TxResult hash={issuanceTx} error={issuanceError} />
        <button
          onClick={() => createIssuance.mutate()}
          disabled={createIssuance.isPending}
          className="mt-4 bg-green-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-green-700 disabled:opacity-50"
        >
          {createIssuance.isPending ? "Creating…" : "Create Issuance"}
        </button>
      </section>
    </div>
  );
}
