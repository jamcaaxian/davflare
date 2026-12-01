import type {
  ConfigPatchRequest,
  ConfigResponse,
  UsageResponse,
} from "@shared/api"

import { apiJson } from "./client"

export const configApi = {
  get() {
    return apiJson<ConfigResponse>("/api/config")
  },

  patch(body: ConfigPatchRequest) {
    return apiJson<ConfigResponse>("/api/config", {
      method: "PATCH",
      json: body,
    })
  },

  usage(refresh = false) {
    return apiJson<UsageResponse>("/api/usage", { query: { refresh } })
  },
}
