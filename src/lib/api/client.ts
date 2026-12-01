import type { ApiErrorBody } from "@shared/api"

/**
 * The one fetch wrapper. Web mode authenticates with the HttpOnly session cookie (same origin);
 * extension embed mode talks to a configured origin with an explicit Authorization header.
 */

export type ApiMode = "web" | "embed"

export interface ApiConfig {
  mode: ApiMode
  /** Origin the API lives on, without trailing slash ("" = same origin). */
  baseUrl: string
  /** Extra headers for every request (embed mode: Authorization). */
  headers: () => Record<string, string>
}

let config: ApiConfig = {
  mode: "web",
  baseUrl: "",
  headers: () => ({}),
}

export function configureApi(next: Partial<ApiConfig>) {
  config = {
    ...config,
    ...next,
    baseUrl: (next.baseUrl ?? config.baseUrl).replace(/\/+$/, ""),
  }
}

export function getApiConfig(): Readonly<ApiConfig> {
  return config
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly body: unknown

  constructor(status: number, code: string, message: string, body?: unknown) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
    this.body = body
  }

  get isNetwork() {
    return this.status === 0
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/* ------------------------------------------------------------------------------------------ */
/* Session expiry: one event that the app shell turns into "go to /login".                    */

type Listener = () => void
const expiredListeners = new Set<Listener>()

export const sessionEvents = {
  onExpired(listener: Listener): () => void {
    expiredListeners.add(listener)
    return () => expiredListeners.delete(listener)
  },
  emitExpired() {
    for (const listener of expiredListeners) listener()
  },
}

/* ------------------------------------------------------------------------------------------ */

export type QueryValue = string | number | boolean | null | undefined
export type Query = Record<string, QueryValue>

export function apiUrl(path: string, query?: Query): string {
  const search = new URLSearchParams()
  if (query) {
    for (const [name, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === false) continue
      search.set(name, value === true ? "1" : String(value))
    }
  }
  const qs = search.toString()
  return `${config.baseUrl}${path}${qs ? `?${qs}` : ""}`
}

export interface ApiRequestInit extends Omit<RequestInit, "body"> {
  query?: Query
  /** Serialised as JSON with the matching Content-Type. */
  json?: unknown
  body?: BodyInit | null
  /** Do not treat 401 as an expired session (auth endpoints, probes). */
  allowUnauthorized?: boolean
}

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])

export async function apiFetch(
  path: string,
  init: ApiRequestInit = {}
): Promise<Response> {
  const { query, json, allowUnauthorized, headers, body, ...rest } = init
  // The request's own headers win: the embed's sign-in checks typed credentials this way.
  const merged = new Headers(config.headers())
  new Headers(headers).forEach((value, name) => merged.set(name, value))
  merged.set("Accept", merged.get("Accept") ?? "application/json")

  let requestBody: BodyInit | null | undefined = body
  if (json !== undefined) {
    merged.set("Content-Type", "application/json")
    requestBody = JSON.stringify(json)
  }

  const method = (rest.method ?? (requestBody ? "POST" : "GET")).toUpperCase()

  let response: Response
  try {
    response = await fetch(apiUrl(path, query), {
      ...rest,
      method,
      headers: merged,
      body: requestBody,
      credentials: config.mode === "web" ? "same-origin" : "omit",
    })
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error
    throw new ApiError(
      0,
      "network",
      (error as Error)?.message || "Network error"
    )
  }

  if (response.ok) return response

  const failure = await toApiError(response)
  if (failure.status === 401 && !allowUnauthorized) sessionEvents.emitExpired()
  // Unsafe requests that hit CSRF protection are a programming error worth surfacing loudly.
  if (
    failure.code === "csrf" &&
    UNSAFE_METHODS.has(method) &&
    import.meta.env.DEV
  ) {
    console.error("[api] CSRF rejection", path)
  }
  throw failure
}

export async function apiJson<T>(
  path: string,
  init: ApiRequestInit = {}
): Promise<T> {
  const response = await apiFetch(path, init)
  if (response.status === 204) return undefined as T
  const text = await response.text()
  return (text ? JSON.parse(text) : undefined) as T
}

async function toApiError(response: Response): Promise<ApiError> {
  const status = response.status
  let text = ""
  try {
    text = await response.text()
  } catch {
    // ignore
  }
  let parsed: unknown
  if (text && (response.headers.get("Content-Type") ?? "").includes("json")) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = undefined
    }
  }
  const body = parsed as Partial<ApiErrorBody> | { error?: unknown } | undefined
  const error = body?.error
  if (error && typeof error === "object" && "code" in error) {
    const { code, message } = error as ApiErrorBody["error"]
    return new ApiError(status, code, message || defaultMessage(status), parsed)
  }
  // Legacy shapes: `{ "error": "code" }` (collect) or plain text bodies.
  if (typeof error === "string")
    return new ApiError(status, error, error, parsed)
  return new ApiError(
    status,
    codeForStatus(status),
    text.trim() || defaultMessage(status),
    parsed
  )
}

function codeForStatus(status: number): string {
  switch (status) {
    case 400:
      return "bad_request"
    case 401:
      return "unauthorized"
    case 403:
      return "forbidden"
    case 404:
      return "not_found"
    case 409:
      return "conflict"
    case 410:
      return "gone"
    case 412:
      return "precondition_failed"
    case 413:
      return "payload_too_large"
    case 429:
      return "rate_limited"
    default:
      return status >= 500 ? "internal" : "unknown"
  }
}

function defaultMessage(status: number): string {
  return `Request failed (${status})`
}
