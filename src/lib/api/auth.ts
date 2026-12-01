import type {
  LoginRequest,
  LoginResponse,
  MeResponse,
  RevokeSessionsResponse,
  SessionsResponse,
} from "@shared/api"

import { ApiError, apiJson } from "./client"

export const authApi = {
  login(body: LoginRequest) {
    return apiJson<LoginResponse>("/api/auth/login", {
      method: "POST",
      json: body,
      allowUnauthorized: true,
    })
  },

  logout() {
    return apiJson<void>("/api/auth/logout", {
      method: "POST",
      allowUnauthorized: true,
    })
  },

  /** The signed-in owner, or `null` when there is no valid session. */
  async me(): Promise<MeResponse | null> {
    try {
      return await apiJson<MeResponse>("/api/auth/me", {
        allowUnauthorized: true,
      })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null
      throw error
    }
  },

  sessions() {
    return apiJson<SessionsResponse>("/api/auth/sessions")
  },

  revokeSession(id: string) {
    return apiJson<void>(`/api/auth/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    })
  },

  revokeOtherSessions() {
    return apiJson<RevokeSessionsResponse>("/api/auth/sessions", {
      method: "DELETE",
    })
  },
}
