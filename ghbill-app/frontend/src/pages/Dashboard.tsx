import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { useMe } from "../hooks/useAuth";
import CopyAddress from "../components/CopyAddress";
import { issuancesApi } from "../api/issuances";
import { usersApi } from "../api/users";
import type { Issuance } from "../types";

function formatUsdc(lamport: string): string {
  const n = Number(lamport) / 1e6;
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function formatRate(bps: string): string {
  return (Number(bps) / 100).toFixed(2) + "%";
}

function formatDate(ts: string): string {
  return new Date(Number(ts) * 1000).toLocaleDateString();
}

function IssuanceCard({ iss }: { iss: Issuance }) {
  return (
    <Link
      to={`/issuance/${iss.contract}/${iss.id}`}
      className="block border border-gray-200 rounded-lg p-4 hover:border-green-400 hover:shadow-sm transition-all bg-white"
    >
      <div className="flex justify-between items-start mb-2">
        <span className="text-xs font-mono font-medium text-green-700 bg-green-50 px-2 py-0.5 rounded">
          {iss.contract}
        </span>
        <span className="text-xs text-gray-500">#{iss.id}</span>
      </div>
      <div className="grid grid-cols-2 gap-y-1 text-sm mt-3">
        <span className="text-gray-500">Rate</span>
        <span className="font-medium">{formatRate(iss.ratePerAnnum)}</span>
        <span className="text-gray-500">Price</span>
        <span className="font-medium">{formatUsdc(iss.currentPrice)}</span>
        <span className="text-gray-500">Face value</span>
        <span className="font-medium">{formatUsdc(iss.faceValue)}</span>
        <span className="text-gray-500">Matures</span>
        <span className="font-medium">{formatDate(iss.maturityDate)}</span>
        <span className="text-gray-500">Available</span>
        <span className="font-medium">
          {(Number(iss.totalSupply) - Number(iss.sold)).toLocaleString()} units
        </span>
      </div>
    </Link>
  );
}

function KycBanner({ tier }: { tier: number }) {
  if (tier > 0) return null;
  return (
    <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 mb-6 text-sm text-yellow-800">
      Your account is not KYC-verified. Contact support to invest in T-bills.
    </div>
  );
}

export default function Dashboard() {
  const { data: me } = useMe();
  const navigate = useNavigate();

  const { data: issuances, isLoading } = useQuery({
    queryKey: ["issuances"],
    queryFn: issuancesApi.list,
  });

  const { data: portfolio } = useQuery({
    queryKey: ["portfolio"],
    queryFn: usersApi.portfolio,
    enabled: !!me,
  });

  const { data: txns } = useQuery({
    queryKey: ["transactions"],
    queryFn: usersApi.transactions,
    enabled: !!me,
  });

  if (!me) {
    navigate("/login");
    return null;
  }

  const hasHoldings =
    portfolio &&
    [...portfolio.GHBILL91, ...portfolio.GHBILL182, ...portfolio.GHBILL364].some(
      (b) => BigInt(b) > 0n
    );

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-gray-900">Dashboard</h1>
        <p className="text-sm text-gray-500 mt-1">
          Wallet: <CopyAddress address={me.address} /> ·{" "}
          KYC Tier: <strong>{me.kycTier === 0 ? "Unverified" : `Tier ${me.kycTier}`}</strong>
        </p>
      </div>

      <KycBanner tier={me.kycTier} />

      {/* Active Issuances */}
      <section className="mb-10">
        <h2 className="text-lg font-medium text-gray-800 mb-3">Available Issuances</h2>
        {isLoading ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : !issuances?.length ? (
          <p className="text-sm text-gray-400">No active issuances at this time.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {issuances.map((iss) => (
              <IssuanceCard key={`${iss.contract}-${iss.id}`} iss={iss} />
            ))}
          </div>
        )}
      </section>

      {/* Portfolio */}
      {hasHoldings && (
        <section className="mb-10">
          <h2 className="text-lg font-medium text-gray-800 mb-3">Your Holdings</h2>
          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                <tr>
                  <th className="px-4 py-2 text-left">Contract</th>
                  <th className="px-4 py-2 text-left">Issuance</th>
                  <th className="px-4 py-2 text-right">Balance (units)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {portfolio?.GHBILL91.map((b, i) =>
                  BigInt(b) > 0n ? (
                    <tr key={`91-${i}`}>
                      <td className="px-4 py-2 font-mono text-xs text-green-700">GHBILL-91</td>
                      <td className="px-4 py-2">#{i + 1}</td>
                      <td className="px-4 py-2 text-right">
                        {(Number(b) / 1e6).toLocaleString()}
                      </td>
                    </tr>
                  ) : null
                )}
                {portfolio?.GHBILL182.map((b, i) =>
                  BigInt(b) > 0n ? (
                    <tr key={`182-${i}`}>
                      <td className="px-4 py-2 font-mono text-xs text-green-700">GHBILL-182</td>
                      <td className="px-4 py-2">#{i + 1}</td>
                      <td className="px-4 py-2 text-right">
                        {(Number(b) / 1e6).toLocaleString()}
                      </td>
                    </tr>
                  ) : null
                )}
                {portfolio?.GHBILL364.map((b, i) =>
                  BigInt(b) > 0n ? (
                    <tr key={`364-${i}`}>
                      <td className="px-4 py-2 font-mono text-xs text-green-700">GHBILL-364</td>
                      <td className="px-4 py-2">#{i + 1}</td>
                      <td className="px-4 py-2 text-right">
                        {(Number(b) / 1e6).toLocaleString()}
                      </td>
                    </tr>
                  ) : null
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Transaction History */}
      {txns && txns.length > 0 && (
        <section>
          <h2 className="text-lg font-medium text-gray-800 mb-3">Transaction History</h2>
          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                <tr>
                  <th className="px-4 py-2 text-left">Type</th>
                  <th className="px-4 py-2 text-left">Contract</th>
                  <th className="px-4 py-2 text-left">Status</th>
                  <th className="px-4 py-2 text-left">Date</th>
                  <th className="px-4 py-2 text-left">Tx</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {txns.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2 capitalize">{t.type.replace("_", " ")}</td>
                    <td className="px-4 py-2 font-mono text-xs text-green-700">{t.contract}</td>
                    <td className="px-4 py-2">
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full ${
                          t.status === "confirmed"
                            ? "bg-green-50 text-green-700"
                            : t.status === "failed"
                            ? "bg-red-50 text-red-700"
                            : "bg-yellow-50 text-yellow-700"
                        }`}
                      >
                        {t.status}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-gray-500">
                      {new Date(t.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-2">
                      {t.tx_hash ? (
                        <span className="font-mono text-xs text-gray-400">
                          {t.tx_hash.slice(0, 10)}…
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
