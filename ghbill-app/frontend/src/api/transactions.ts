import { api } from "./client";

export const transactionsApi = {
  buy: (contract: string, issuanceId: number, tokens: string) =>
    api.post<{ txHash: string }>("/api/transactions/buy", { contract, issuanceId, tokens }),

  redeem: (contract: string, issuanceId: number) =>
    api.post<{ txHash: string }>("/api/transactions/redeem", { contract, issuanceId }),

  earlyRedeem: (contract: string, issuanceId: number) =>
    api.post<{ txHash: string }>("/api/transactions/early-redeem", { contract, issuanceId }),
};
