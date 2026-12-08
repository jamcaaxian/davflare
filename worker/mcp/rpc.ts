/**
 * JSON-RPC 2.0 for MCP, independent of HTTP and storage: parsing (single messages and batches),
 * protocol negotiation and method dispatch. Tool execution is injected.
 *
 * Legacy compatibility (legacy/functions/_mcpRpc.ts): `jsonrpc` is not enforced, `initialized` /
 * `notifications/initialized` sent WITH an id answer `{}`, `tools/call` accepts `arguments` as a
 * JSON string, unknown tools are tool errors (not protocol errors).
 */
import {
  JSON_RPC_ERRORS,
  MCP_LATEST_PROTOCOL_VERSION,
  MCP_MAX_BATCH,
  MCP_PROTOCOL_VERSIONS,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  MCP_STRUCTURED_CONTENT_SINCE,
  type JsonRpcId,
  type JsonRpcResponse,
  type McpInitializeResult,
  type McpProtocolVersion,
} from "@shared/api/mcp"
import { MCP_TOOLS } from "./catalog"
import { toToolResult, type ToolArgs, type ToolOutput } from "./result"

export interface RpcOptions {
  /** Run a tool (never throws for tool failures; see tools/index.ts). */
  callTool: (name: string, args: ToolArgs) => Promise<ToolOutput>
  /** Value of the `MCP-Protocol-Version` request header, if any. */
  protocolHeader?: string | null
  /** A read-only token: `tools/list` leaves out the tools that write (they would only refuse). */
  readOnly?: boolean
}

/** `null` when nothing needs an answer (only notifications / responses): HTTP 202. */
export type RpcReply = JsonRpcResponse | JsonRpcResponse[] | null

const INSTRUCTIONS =
  "Davflare is a personal cloud drive on Cloudflare R2. Paths are object keys without a leading slash; " +
  'the root is "". Uploads over 1 MiB are chunked automatically (25 MB cap); download and zip page ' +
  "larger content with part/partSize. delete moves to the trash unless hard=true (trash_list / " +
  "trash_restore undo it). share_create, publish_site and image_upload make content public."

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isValidId(value: unknown): value is JsonRpcId {
  return (
    value === null ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  )
}

export function rpcResult(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result }
}

export function rpcError(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown
): JsonRpcResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  }
}

const invalidRequest = (id: JsonRpcId = null) =>
  rpcError(id, JSON_RPC_ERRORS.invalidRequest, "Invalid Request")

/** The requested version when supported, else the newest one we speak. */
export function negotiateProtocolVersion(
  requested: unknown
): McpProtocolVersion {
  return (MCP_PROTOCOL_VERSIONS as readonly unknown[]).includes(requested)
    ? (requested as McpProtocolVersion)
    : MCP_LATEST_PROTOCOL_VERSION
}

/**
 * The `MCP-Protocol-Version` header names a version this server speaks (or is absent: clients before
 * 2025-06-18 send none). `initialize` is exempt: the version is negotiated there, so a client may
 * still announce a newer one it prefers.
 */
export function acceptsProtocolHeader(
  header: string | null | undefined,
  payload: unknown
): boolean {
  if (header === null || header === undefined) return true
  if ((MCP_PROTOCOL_VERSIONS as readonly string[]).includes(header.trim()))
    return true
  return isPlainObject(payload) && payload.method === "initialize"
}

/** Clients on 2025-06-18+ send that version in every request header; older ones send none. */
export function wantsStructuredContent(
  header: string | null | undefined
): boolean {
  const version = header?.trim() ?? ""
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(version) &&
    version >= MCP_STRUCTURED_CONTENT_SINCE
  )
}

export function initializeResult(params: unknown): McpInitializeResult {
  return {
    protocolVersion: negotiateProtocolVersion(
      isPlainObject(params) ? params.protocolVersion : undefined
    ),
    capabilities: { tools: {} },
    serverInfo: {
      name: MCP_SERVER_NAME,
      title: "Davflare",
      version: MCP_SERVER_VERSION,
    },
    instructions: INSTRUCTIONS,
  }
}

/** `tools/call` params → name + arguments (an object, or a JSON string holding one). */
export function parseToolCall(
  params: unknown
): { name: string; args: ToolArgs } | { error: string } {
  if (
    !isPlainObject(params) ||
    typeof params.name !== "string" ||
    !params.name
  ) {
    return { error: "tools/call requires params.name" }
  }
  let args: unknown = params.arguments
  if (typeof args === "string") {
    try {
      args = JSON.parse(args)
    } catch {
      return { error: "tools/call arguments is not valid JSON" }
    }
  }
  if (args === undefined || args === null) args = {}
  if (!isPlainObject(args))
    return { error: "tools/call arguments must be an object" }
  return { name: params.name, args }
}

/** One message of a request body → its response, or null for notifications and client responses. */
export async function handleMessage(
  message: unknown,
  options: RpcOptions
): Promise<JsonRpcResponse | null> {
  if (!isPlainObject(message)) return invalidRequest()
  const hasId = Object.prototype.hasOwnProperty.call(message, "id")
  if (hasId && !isValidId(message.id)) return invalidRequest()
  const id: JsonRpcId = hasId ? (message.id as JsonRpcId) : null
  const method = message.method

  if (
    method === undefined &&
    hasId &&
    ("result" in message || "error" in message)
  ) {
    return null // a response to a server request; we never send any, so there is nothing to do
  }
  if (typeof method !== "string" || !method) return invalidRequest(id)

  if (method === "notifications/initialized" || method === "initialized") {
    return hasId ? rpcResult(id, {}) : null
  }
  if (!hasId) return null // other notifications (cancelled, progress, roots/list_changed…)

  switch (method) {
    case "initialize":
      return rpcResult(id, initializeResult(message.params))
    case "ping":
      return rpcResult(id, {})
    case "tools/list":
      return rpcResult(id, {
        tools: options.readOnly
          ? MCP_TOOLS.filter((tool) => tool.annotations.readOnlyHint)
          : MCP_TOOLS,
      })
    case "tools/call": {
      const call = parseToolCall(message.params)
      if ("error" in call)
        return rpcError(
          id,
          JSON_RPC_ERRORS.invalidParams,
          "Invalid params",
          call.error
        )
      const output = await options.callTool(call.name, call.args)
      return rpcResult(
        id,
        toToolResult(output, wantsStructuredContent(options.protocolHeader))
      )
    }
    default:
      return rpcError(
        id,
        JSON_RPC_ERRORS.methodNotFound,
        "Method not found",
        method
      )
  }
}

/** The answer to a body that is not JSON. */
export const parseErrorReply = (): JsonRpcResponse =>
  rpcError(null, JSON_RPC_ERRORS.parseError, "Parse error")

/**
 * A whole (parsed) request body. Batches run in order (tools may depend on each other) and answer
 * with an array of the responses that exist; an empty batch or one over MCP_MAX_BATCH is invalid.
 */
export async function handleRpcPayload(
  payload: unknown,
  options: RpcOptions
): Promise<RpcReply> {
  if (!Array.isArray(payload)) return handleMessage(payload, options)
  if (payload.length === 0) return invalidRequest()
  if (payload.length > MCP_MAX_BATCH) {
    return rpcError(
      null,
      JSON_RPC_ERRORS.invalidRequest,
      "Invalid Request",
      `batch exceeds ${MCP_MAX_BATCH} messages`
    )
  }
  const responses: JsonRpcResponse[] = []
  for (const message of payload) {
    const response = await handleMessage(message, options)
    if (response) responses.push(response)
  }
  return responses.length > 0 ? responses : null
}

/** handleRpcPayload for a raw body (tests, tools). */
export async function handleRpcBody(
  raw: string,
  options: RpcOptions
): Promise<RpcReply> {
  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    return parseErrorReply()
  }
  return handleRpcPayload(payload, options)
}
