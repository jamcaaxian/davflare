/**
 * A small MCP client for the playground: JSON-RPC over `POST /mcp` (shared/api/mcp.ts).
 *
 * Session mode sends the owner's cookie (same origin, so the CSRF Origin check passes). Token mode
 * sends `Authorization: Bearer …` and omits cookies — otherwise the session would win on the
 * server and the token's read-only / folder limits could not be tried out.
 */
import type {
  JsonRpcId,
  JsonRpcRequest,
  JsonRpcResponse,
  McpInitializeResult,
  McpServerInfo,
  McpTool,
  McpToolResult,
} from "@shared/api"
import { MCP_LATEST_PROTOCOL_VERSION } from "@shared/api"

import { apiUrl, getApiConfig, sessionEvents } from "@/lib/api"
import { appOrigin } from "@/lib/paths"

export type McpAuth = { kind: "session" } | { kind: "token"; token: string }

export interface McpExchange {
  request: JsonRpcRequest
  /** HTTP status (202 for notifications). */
  status: number
  /** Parsed JSON body; `null` for empty answers. */
  body: unknown
  durationMs: number
}

/** The HTTP request failed before JSON-RPC could answer (401, 404 switch off, network…). */
export class McpHttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = "McpHttpError"
    this.status = status
  }
}

let nextId = 1
export function nextRequestId(): number {
  return nextId++
}

export function rpcRequest(
  method: string,
  params?: unknown,
  id: JsonRpcId = nextRequestId()
): JsonRpcRequest {
  const request: JsonRpcRequest = { jsonrpc: "2.0", id, method }
  if (params !== undefined) request.params = params
  return request
}

/** A notification: no `id`, so the server answers 202 without a body. */
export function rpcNotification(
  method: string,
  params?: unknown
): JsonRpcRequest {
  const request: JsonRpcRequest = { jsonrpc: "2.0", method }
  if (params !== undefined) request.params = params
  return request
}

export function toolCallRequest(
  name: string,
  args: Record<string, unknown>
): JsonRpcRequest {
  return rpcRequest("tools/call", { name, arguments: args })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Message of an error body: `{error:{message}}` (API), a JSON-RPC error, or the plain text. */
function errorMessage(text: string, body: unknown, status: number): string {
  if (isRecord(body) && isRecord(body.error)) {
    const message = body.error.message
    if (typeof message === "string" && message) return message
  }
  return text.trim() || `HTTP ${status}`
}

/**
 * "session" is the signed-in owner: the cookie in the web app, and in the extension's embed (no
 * cookie there) the drive's own Authorization header. A token always sends itself.
 */
export function mcpHeaders(
  auth: McpAuth,
  protocolVersion?: string
): Record<string, string> {
  const headers: Record<string, string> = {
    ...(auth.kind === "session" ? getApiConfig().headers() : {}),
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  }
  if (protocolVersion) headers["MCP-Protocol-Version"] = protocolVersion
  if (auth.kind === "token")
    headers.Authorization = `Bearer ${auth.token.trim()}`
  return headers
}

function mcpCredentials(auth: McpAuth): RequestCredentials {
  return auth.kind === "session" && getApiConfig().mode === "web"
    ? "same-origin"
    : "omit"
}

/** One POST /mcp. Non-2xx answers throw McpHttpError; JSON-RPC errors are returned in `body`. */
export async function mcpExchange(
  auth: McpAuth,
  request: JsonRpcRequest,
  options: { protocolVersion?: string; signal?: AbortSignal } = {}
): Promise<McpExchange> {
  const started = performance.now()
  let response: Response
  try {
    response = await fetch(apiUrl("/mcp"), {
      method: "POST",
      headers: mcpHeaders(auth, options.protocolVersion),
      body: JSON.stringify(request),
      credentials: mcpCredentials(auth),
      signal: options.signal,
    })
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error
    throw new McpHttpError(0, (error as Error)?.message || "Network error")
  }
  const text = await response.text()
  const durationMs = Math.round(performance.now() - started)
  let body: unknown = null
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = null
    }
  }
  if (!response.ok) {
    if (response.status === 401 && auth.kind === "session")
      sessionEvents.emitExpired()
    throw new McpHttpError(
      response.status,
      errorMessage(text, body, response.status)
    )
  }
  return { request, status: response.status, body, durationMs }
}

/** The `result` of a JSON-RPC response, or an Error carrying its JSON-RPC error. */
function resultOf<T>(exchange: McpExchange): T {
  const body = exchange.body as JsonRpcResponse<T> | null
  if (!body || typeof body !== "object") throw new Error("Invalid MCP response")
  if ("error" in body)
    throw new Error(body.error.message || `MCP error ${body.error.code}`)
  return body.result
}

export interface McpConnection {
  protocolVersion: string
  serverInfo: McpServerInfo
  tools: McpTool[]
  durationMs: number
}

/** initialize → notifications/initialized → tools/list. */
export async function connectMcp(
  auth: McpAuth,
  signal?: AbortSignal
): Promise<McpConnection> {
  const init = await mcpExchange(
    auth,
    rpcRequest("initialize", {
      protocolVersion: MCP_LATEST_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "davflare-playground", version: "2.0.0" },
    }),
    { signal }
  )
  const initialized = resultOf<McpInitializeResult>(init)
  const protocolVersion = initialized.protocolVersion
  const note = await mcpExchange(
    auth,
    rpcNotification("notifications/initialized"),
    { protocolVersion, signal }
  )
  const list = await mcpExchange(auth, rpcRequest("tools/list"), {
    protocolVersion,
    signal,
  })
  const { tools } = resultOf<{ tools: McpTool[] }>(list)
  if (!Array.isArray(tools)) throw new Error("Invalid tools/list result")
  return {
    protocolVersion,
    serverInfo: initialized.serverInfo,
    tools,
    durationMs: init.durationMs + note.durationMs + list.durationMs,
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Tool call outcomes                                                                          */

export type RunOutcome =
  | {
      kind: "ok" | "tool-error"
      /** The tool's text content. */
      text: string
      /** `text` parsed as JSON, when it is JSON. */
      json?: unknown
    }
  | { kind: "rpc-error"; code: number; message: string; data?: unknown }
  | { kind: "http-error"; status: number; message: string }

export interface RunRecord {
  outcome: RunOutcome
  durationMs: number
  status: number
  /** The JSON-RPC response body (for the raw view). */
  raw: unknown
  at: number
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch {
    return { ok: false }
  }
}

export function interpretToolResponse(body: unknown): RunOutcome {
  if (!isRecord(body)) return { kind: "tool-error", text: "" }
  if (isRecord(body.error)) {
    return {
      kind: "rpc-error",
      code: Number(body.error.code),
      message: String(body.error.message ?? ""),
      data: body.error.data,
    }
  }
  const result = (
    isRecord(body.result) ? body.result : {}
  ) as Partial<McpToolResult>
  const text = Array.isArray(result.content)
    ? result.content
        .map((part) => (typeof part?.text === "string" ? part.text : ""))
        .join("\n")
    : ""
  const parsed = parseJson(text)
  const kind = result.isError ? "tool-error" : "ok"
  return parsed.ok ? { kind, text, json: parsed.value } : { kind, text }
}

/** Run one tool and turn every way it can end into a RunRecord (never throws, except aborts). */
export async function runTool(
  auth: McpAuth,
  name: string,
  args: Record<string, unknown>,
  options: { protocolVersion?: string; signal?: AbortSignal } = {}
): Promise<RunRecord> {
  const started = performance.now()
  try {
    const exchange = await mcpExchange(
      auth,
      toolCallRequest(name, args),
      options
    )
    return {
      outcome: interpretToolResponse(exchange.body),
      durationMs: exchange.durationMs,
      status: exchange.status,
      raw: exchange.body,
      at: Date.now(),
    }
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error
    const status = error instanceof McpHttpError ? error.status : 0
    const message = error instanceof Error ? error.message : String(error)
    return {
      outcome: { kind: "http-error", status, message },
      durationMs: Math.round(performance.now() - started),
      status,
      raw: null,
      at: Date.now(),
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* curl                                                                                        */

export const CURL_TOKEN_ENV = "DAVFLARE_API_KEY"

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

/** A copy-pasteable curl for `request`. The token is never embedded: it comes from an env var. */
export function buildCurl(
  endpoint: string,
  request: JsonRpcRequest,
  protocolVersion?: string
): string {
  const lines = [
    `curl -sS -X POST ${shellQuote(endpoint)}`,
    `  -H "Authorization: Bearer $${CURL_TOKEN_ENV}"`,
    `  -H 'Content-Type: application/json'`,
    `  -H 'Accept: application/json, text/event-stream'`,
  ]
  if (protocolVersion)
    lines.push(`  -H ${shellQuote(`MCP-Protocol-Version: ${protocolVersion}`)}`)
  lines.push(`  -d ${shellQuote(JSON.stringify(request))}`)
  return lines.join(" \\\n")
}

export function mcpEndpointUrl(origin = appOrigin()): string {
  return `${origin.replace(/\/+$/, "")}${apiUrl("/mcp")}`
}
