import type {
  CreateTokenRequest,
  CreateTokenResponse,
  TokenSummary,
} from "@shared/api"

import { apiJson } from "./client"

/** Access tokens (`/api/keys`): API keys and per-device WebDAV credentials. */
export const tokensApi = {
  list() {
    return apiJson<TokenSummary[]>("/api/keys")
  },

  create(body: CreateTokenRequest) {
    return apiJson<CreateTokenResponse>("/api/keys", {
      method: "POST",
      json: body,
    })
  },

  revoke(id: string) {
    return apiJson<void>("/api/keys", { method: "DELETE", query: { id } })
  },
}
