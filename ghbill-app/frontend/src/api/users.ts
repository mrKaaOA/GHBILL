import { api } from "./client";
import type { User, Portfolio, Transaction } from "../types";

export const usersApi = {
  me:           () => api.get<User>("/api/users/me"),
  portfolio:    () => api.get<Portfolio>("/api/users/me/portfolio"),
  transactions: () => api.get<Transaction[]>("/api/users/me/transactions"),
};
