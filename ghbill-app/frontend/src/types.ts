export interface User {
  id: number;
  email: string;
  address: string;
  kycTier: number;
  isAdmin: boolean;
  createdAt: string;
}

export interface Issuance {
  contract: "GHBILL-91" | "GHBILL-182" | "GHBILL-364";
  id: string;
  ratePerAnnum: string;    // basis points × 100  (e.g. "2550" = 25.50%)
  maturityDate: string;    // unix timestamp string
  issuanceDate: string;
  faceValue: string;       // USDC in lamport units (6 decimals)
  totalSupply: string;
  sold: string;
  active: boolean;
  currentPrice: string;    // USDC in lamport units
}

export interface Portfolio {
  GHBILL91: string[];
  GHBILL182: string[];
  GHBILL364: string[];
}

export interface Transaction {
  id: number;
  type: "buy" | "redeem" | "early_redeem" | "settle";
  contract: string;
  issuance_id: number;
  amount_units: string;
  tx_hash: string | null;
  status: "pending" | "confirmed" | "failed";
  created_at: string;
}
