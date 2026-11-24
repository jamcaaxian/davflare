/**
 * MCP test helpers: JSON-RPC over the real `/mcp` route (SELF.fetch through worker/index.ts).
 *
 *   const key = await mcpToken()                         // token with scope "mcp"
 *   const res = await mcpTool("list", { path: "" }, { key })
 *   expect(res.ok).toBe(true); res.json.items …
 */
import { call, createToken } from "./helpers"

export interface McpInit {
  /** Token sent as `X-Api-Key` (omit for none). */
  key?: string
  /** Cookie header (owner session); Origin is set to the drive origin. */
  cookie?: string
  headers?: Record<string, string>
}

/** A token for MCP (default scopes ["mcp"]); extra fields go to POST /api/keys. */
export async function mcpToken(
  body: Record<string, unknown> = {}
): Promise<string> {
  return (await createToken({ name: "mcp-test", scopes: ["mcp"], ...body })).key
}

export function mcpPost(body: unknown, init: McpInit = {}): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...init.headers,
  }
  if (init.key) headers["X-Api-Key"] = init.key
  if (init.cookie) headers.Origin ??= "https://drive.test"
  return call("/mcp", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers,
    cookie: init.cookie,
  })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Loose = any

export async function mcpRpc(
  body: unknown,
  init: McpInit = {}
): Promise<Loose> {
  const res = await mcpPost(body, init)
  if (res.status !== 200)
    throw new Error(`mcp HTTP ${res.status}: ${await res.text()}`)
  return res.json()
}

export interface ToolCall {
  ok: boolean
  text: string
  /** Parsed text when it is JSON, else the text itself. */
  json: Loose
  result: Loose
}

export async function mcpTool(
  name: string,
  args: Record<string, unknown> = {},
  init: McpInit = {}
): Promise<ToolCall> {
  const body = await mcpRpc(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    },
    init
  )
  if (!body.result)
    throw new Error(`tools/call ${name}: ${JSON.stringify(body)}`)
  const text = body.result.content[0].text as string
  let json: Loose = text
  try {
    json = JSON.parse(text)
  } catch {
    // plain-text results ("HTTP 204", errors)
  }
  return { ok: body.result.isError !== true, text, json, result: body.result }
}
