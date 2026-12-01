import type * as React from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render } from "@testing-library/react"
import { vi } from "vitest"

import "@/app/i18n"

import { TooltipProvider } from "@/components/ui/tooltip"
import { I18nProvider } from "@/lib/i18n"

/** A component inside the providers every feature page needs (query client, i18n, tooltips). */
export function renderWithProviders(
  ui: React.ReactElement,
  client?: QueryClient
) {
  const queryClient =
    client ??
    new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })
  const view = render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <TooltipProvider>{ui}</TooltipProvider>
      </I18nProvider>
    </QueryClientProvider>
  )
  return { queryClient, ...view }
}

export interface RecordedCall {
  method: string
  path: string
  search: URLSearchParams
  headers: Headers
  body: unknown
}

type Reply = Response | { status?: number; json?: unknown } | undefined

/**
 * Routes `fetch` by `"METHOD /path"`; unknown routes 404. Every call is recorded (JSON bodies parsed).
 * `reply` may be a function to answer differently per call.
 */
export function routeFetch(
  routes: Record<string, Reply | ((call: RecordedCall) => Reply)>
) {
  const calls: RecordedCall[] = []
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
      "http://test"
    )
    const method = (init?.method ?? "GET").toUpperCase()
    let body: unknown = init?.body ?? null
    if (typeof body === "string") {
      try {
        body = JSON.parse(body)
      } catch {
        // keep the raw string
      }
    }
    const call: RecordedCall = {
      method,
      path: url.pathname,
      search: url.searchParams,
      headers: new Headers(init?.headers),
      body,
    }
    calls.push(call)
    const route = routes[`${method} ${url.pathname}`]
    const reply = typeof route === "function" ? route(call) : route
    if (reply instanceof Response) return reply
    if (!reply) return new Response("Not Found", { status: 404 })
    if (reply.json === undefined)
      return new Response(null, { status: reply.status ?? 204 })
    return new Response(JSON.stringify(reply.json), {
      status: reply.status ?? 200,
      headers: { "Content-Type": "application/json" },
    })
  })
  vi.stubGlobal("fetch", mock)
  return {
    mock,
    calls,
    find: (method: string, path: string) =>
      calls.filter((c) => c.method === method && c.path === path),
  }
}
