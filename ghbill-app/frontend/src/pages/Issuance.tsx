import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { issuancesApi } from "../api/issuances";
import { transactionsApi } from "../api/transactions";
import { useMe } from "../hooks/useAuth";
import { api } from "../api/client";

function formatUsdc(lamport: string): string {
  return (Number(lamport) / 1e6).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 4,
  });
}

function formatDate(ts: string): string {
  return new Date(Number(ts) * 1000).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function daysUntil(ts: string): number {
  return Math.ceil((Number(ts) * 1000 - Date.now()) / 86_400_000);
}

function TxBox({ label, hash, error, onReset }: { label: string; hash: string; error: string | null; onReset: () => void }) {
  if (error) return <p className="text-sm text-red-500 mt-2">{error}</p>;
  return (
    <div className="bg-green-50 border border-green-200 rounded-lg p-4">
      <p className="text-sm text-green-800 font-medium">{label}</p>
      <p className="text-xs font-mono text-green-700 mt-1 break-all">{hash}</p>
      <button onClick={onReset} className="text-xs text-green-600 mt-3 hover:underline">
        Done
      </button>
    </div>
  );
}

export default function IssuancePage() {
  const { contract, id } = useParams<{ contract: string; id: string }>();
  const { data: me } = useMe();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [tokens, setTokens] = useState("100");
  const [buyHash, setBuyHash] = useState<string | null>(null);
  const [buyError, setBuyError] = useState<string | null>(null);
  const [redeemHash, setRedeemHash] = useState<string | null>(null);
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [earlyHash, setEarlyHash] = useState<string | null>(null);
  const [earlyError, setEarlyError] = useState<string | null>(null);

  const { data: iss, isLoading } = useQuery({
    queryKey: ["issuance", contract, id],
    queryFn: () => issuancesApi.get(contract!, id!),
    enabled: !!contract && !!id,
  });

  const { data: balanceData } = useQuery({
    queryKey: ["balance", contract, id],
    queryFn: () => api.get<{ balance: string }>(`/api/users/me/balance/${contract}/${id}`),
    enabled: !!contract && !!id && !!me,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["portfolio"] });
    qc.invalidateQueries({ queryKey: ["transactions"] });
    qc.invalidateQueries({ queryKey: ["issuance", contract, id] });
    qc.invalidateQueries({ queryKey: ["balance", contract, id] });
  };

  const buy = useMutation({
    mutationFn: () => transactionsApi.buy(contract!.toUpperCase(), Number(id), tokens),
    onSuccess: (data) => { setBuyHash(data.txHash); invalidate(); },
    onError: (e: Error) => setBuyError(e.message),
  });

  const redeem = useMutation({
    mutationFn: () => transactionsApi.redeem(contract!.toUpperCase(), Number(id)),
    onSuccess: (data) => { setRedeemHash(data.txHash); invalidate(); },
    onError: (e: Error) => setRedeemError(e.message),
  });

  const earlyRedeem = useMutation({
    mutationFn: () => transactionsApi.earlyRedeem(contract!.toUpperCase(), Number(id)),
    onSuccess: (data) => { setEarlyHash(data.txHash); invalidate(); },
    onError: (e: Error) => setEarlyError(e.message),
  });

  if (!me) { navigate("/login"); return null; }
  if (isLoading) return <p className="text-gray-400 text-sm">Loading…</p>;
  if (!iss) return <p className="text-red-500 text-sm">Issuance not found.</p>;

  const price = Number(iss.currentPrice) / 1e6;
  const tokenCount = Number(tokens) || 0;
  const cost = (price * tokenCount).toFixed(6);
  const days = daysUntil(iss.maturityDate);
  const isMatured = days <= 0;
  const userBalance = BigInt(balanceData?.balance ?? "0");
  const hasHolding = userBalance > 0n;

  return (
    <div className="max-w-2xl mx-auto">
      <button
        onClick={() => navigate(-1)}
        className="text-sm text-gray-500 hover:text-gray-700 mb-4 flex items-center gap-1"
      >
        ← Back
      </button>

      <div className="bg-white border border-gray-200 rounded-xl p-6 mb-6">
        <div className="flex justify-between items-start mb-4">
          <div>
            <span className="text-xs font-mono font-medium text-green-700 bg-green-50 px-2 py-0.5 rounded">
              {iss.contract}
            </span>
            <h1 className="text-xl font-semibold text-gray-900 mt-2">
              Issuance #{iss.id}
            </h1>
          </div>
          <span
            className={`text-xs px-2 py-1 rounded-full ${
              iss.active ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-500"
            }`}
          >
            {iss.active ? "Active" : "Inactive"}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-gray-500">Annual Rate</dt>
            <dd className="font-semibold text-lg">{(Number(iss.ratePerAnnum) / 100).toFixed(2)}%</dd>
          </div>
          <div>
            <dt className="text-gray-500">Current Price</dt>
            <dd className="font-semibold text-lg">{formatUsdc(iss.currentPrice)}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Face Value (at maturity)</dt>
            <dd className="font-medium">{formatUsdc(iss.faceValue)}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Maturity Date</dt>
            <dd className="font-medium">
              {formatDate(iss.maturityDate)}{" "}
              {isMatured ? (
                <span className="text-orange-600 text-xs">(matured)</span>
              ) : (
                <span className="text-gray-400 text-xs">({days} days)</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-gray-500">Issued</dt>
            <dd className="font-medium">{formatDate(iss.issuanceDate)}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Remaining</dt>
            <dd className="font-medium">
              {((Number(iss.totalSupply) - Number(iss.sold)) / 1e6).toLocaleString()} /{" "}
              {(Number(iss.totalSupply) / 1e6).toLocaleString()} tokens
            </dd>
          </div>
          {hasHolding && (
            <div>
              <dt className="text-gray-500">Your Balance</dt>
              <dd className="font-medium text-green-700">
                {(Number(userBalance) / 1e6).toLocaleString()} tokens
              </dd>
            </div>
          )}
        </dl>
      </div>

      {/* Redeem at maturity */}
      {isMatured && hasHolding && (
        <div className="bg-white border border-green-200 rounded-xl p-6 mb-4">
          <h2 className="text-base font-medium text-gray-800 mb-1">Redeem at Maturity</h2>
          <p className="text-sm text-gray-500 mb-4">
            Receive face value ({formatUsdc(iss.faceValue)}) per token for your{" "}
            {(Number(userBalance) / 1e6).toLocaleString()} tokens.
          </p>
          {redeemHash ? (
            <TxBox label="Redemption submitted!" hash={redeemHash} error={null} onReset={() => setRedeemHash(null)} />
          ) : (
            <>
              {redeemError && <p className="text-sm text-red-500 mb-3">{redeemError}</p>}
              <button
                onClick={() => redeem.mutate()}
                disabled={redeem.isPending}
                className="w-full bg-green-600 text-white py-2.5 rounded-md text-sm font-medium hover:bg-green-700 disabled:opacity-50"
              >
                {redeem.isPending ? "Submitting…" : "Redeem Tokens"}
              </button>
            </>
          )}
        </div>
      )}

      {/* Early redemption */}
      {iss.active && !isMatured && hasHolding && (
        <div className="bg-white border border-orange-200 rounded-xl p-6 mb-4">
          <h2 className="text-base font-medium text-gray-800 mb-1">Early Redemption</h2>
          <p className="text-sm text-gray-500 mb-4">
            Redeem before maturity. A penalty will be applied — you will receive less than face value.
          </p>
          {earlyHash ? (
            <TxBox label="Early redemption submitted!" hash={earlyHash} error={null} onReset={() => setEarlyHash(null)} />
          ) : (
            <>
              {earlyError && <p className="text-sm text-red-500 mb-3">{earlyError}</p>}
              <button
                onClick={() => earlyRedeem.mutate()}
                disabled={earlyRedeem.isPending}
                className="w-full bg-orange-500 text-white py-2.5 rounded-md text-sm font-medium hover:bg-orange-600 disabled:opacity-50"
              >
                {earlyRedeem.isPending ? "Submitting…" : "Request Early Redemption"}
              </button>
            </>
          )}
        </div>
      )}

      {/* Buy Form */}
      {iss.active && !isMatured && me.kycTier > 0 && (
        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <h2 className="text-base font-medium text-gray-800 mb-4">Buy Tokens</h2>

          {buyHash ? (
            <TxBox label="Purchase submitted!" hash={buyHash} error={null} onReset={() => setBuyHash(null)} />
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Number of tokens (whole units)
                </label>
                <input
                  type="number"
                  min="1"
                  value={tokens}
                  onChange={(e) => setTokens(e.target.value)}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                />
              </div>
              <div className="bg-gray-50 rounded-lg px-4 py-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-500">Price per token</span>
                  <span>{formatUsdc(iss.currentPrice)}</span>
                </div>
                <div className="flex justify-between mt-1 font-medium">
                  <span className="text-gray-700">Total cost (USDC)</span>
                  <span>${cost}</span>
                </div>
              </div>
              {buyError && <p className="text-sm text-red-500">{buyError}</p>}
              <button
                onClick={() => buy.mutate()}
                disabled={buy.isPending || !tokens || tokenCount <= 0}
                className="w-full bg-green-600 text-white py-2.5 rounded-md text-sm font-medium hover:bg-green-700 disabled:opacity-50"
              >
                {buy.isPending ? "Submitting transaction…" : `Buy ${tokens} tokens`}
              </button>
            </div>
          )}
        </div>
      )}

      {me.kycTier === 0 && (
        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 text-sm text-yellow-800">
          KYC verification required to purchase tokens.
        </div>
      )}
    </div>
  );
}
