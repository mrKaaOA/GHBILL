import { api } from "./client";
import type { User } from "../types";

export const authApi = {
  register: (email: string, password: string) =>
    api.post<User>("/api/auth/register", { email, password }),

  login: (email: string, password: string) =>
    api.post<User>("/api/auth/login", { email, password }),

  logout: () => api.post<{ ok: boolean }>("/api/auth/logout", {}),
};
