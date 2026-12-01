import { createMemoryHistory, RouterProvider } from "@tanstack/react-router"
import { render } from "@testing-library/react"
import { vi } from "vitest"
import type {
  ConfigResponse,
  ListItem,
  MeResponse,
  UsageResponse,
} from "@shared/api"

import "@/app/i18n"
import "@/features/registry"
import "@/app/shell/builtin-commands"

import { AppProviders } from "@/app/providers"
import { createQueryClient } from "@/app/query-client"
import { createAppRouter } from "@/app/router"

export const ME: MeResponse = {
  username: "ada",
  via: "session",
  session: {
    id: "s1",
    createdAt: "2026-11-01T00:00:00Z",
    lastSeenAt: "2026-11-07T00:00:00Z",
    expiresAt: "2026-12-01T00:00:00Z",
    userAgent: null,
    ip: null,
    current: true,
  },
}

export const CONFIG: ConfigResponse = {
  username: "ada",
  publicRead: false,
  sitesHost: null,
  trashRetentionDays: 30,
  webdav: true,
  mcp: true,
  apiKey: true,
  sites: true,
  imageHost: true,
}

export const USAGE: UsageResponse = {
  objects: 1234,
  bytes: 3.2 * 1024 ** 3,
  internalObjects: 10,
  internalBytes: 2048,
  updatedAt: "2026-11-07T00:00:00Z",
}

export function item(key: string, isDir = false, size = 1024): ListItem {
  const name = key.slice(key.lastIndexOf("/") + 1)
  return {
    key,
    name,
    size: isDir ? 0 : size,
    isDir,
    uploaded: isDir ? null : "2026-11-06T10:00:00Z",
    updated: isDir ? null : "2026-11-06T10:00:00Z",
    etag: isDir ? null : `"etag-${name}"`,
  }
}

export interface MockApi {
  me?: MeResponse | null
  list?: Record<string, ListItem[] | number>
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

/** Routes `fetch` to canned responses; unknown endpoints 404. */
export function mockApi({ me = ME, list = {} }: MockApi = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
      "http://test"
    )
    switch (url.pathname) {
      case "/api/auth/me":
        return me ? json(me) : new Response("Unauthorized", { status: 401 })
      case "/api/config":
        return json(CONFIG)
      case "/api/usage":
        return json(USAGE)
      case "/api/list": {
        const folder = (url.searchParams.get("path") ?? "").replace(/\/+$/, "")
        const entry = list[folder]
        if (typeof entry === "number")
          return new Response("error", { status: entry })
        return entry
          ? json({ items: entry })
          : new Response("目录不存在", { status: 404 })
      }
      default:
        return new Response("Not Found", { status: 404 })
    }
  })
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

export function renderApp(path: string) {
  const queryClient = createQueryClient()
  queryClient.setDefaultOptions({ queries: { retry: false } })
  const router = createAppRouter({
    queryClient,
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  const view = render(
    <AppProviders queryClient={queryClient}>
      <RouterProvider router={router} />
    </AppProviders>
  )
  return { router, queryClient, ...view }
}
