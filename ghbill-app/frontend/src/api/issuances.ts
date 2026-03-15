import { api } from "./client";
import type { Issuance } from "../types";

export const issuancesApi = {
  list: () => api.get<Issuance[]>("/api/issuances"),

  get: (contract: string, id: string) =>
    api.get<Issuance>(`/api/issuances/${contract.toLowerCase()}/${id}`),
};
