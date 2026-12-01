/**
 * MCP — `/mcp` (legacy contract: legacy/functions/_mcp*.ts + mcp.ts, docs/API.md "MCP").
 *
 * Streamable HTTP with JSON responses (no SSE, no sessions):
 *
 *   POST    /mcp   one JSON-RPC 2.0 message or a batch (array)
 *                  → 200 JSON response (an array for batches)
 *                  → 202 empty when the body held only notifications / responses
 *   OPTIONS /mcp   → 204 CORS preflight (`Access-Control-Allow-Origin: *`)
 *   other methods  → 405 (`Allow: POST, OPTIONS`)
 *
 * Auth: a token with scope "mcp" (`Authorization: Bearer` or `X-Api-Key`), or the owner (session
 * cookie — the /playground page — or Basic). Missing/invalid credentials → 401 (legacy messages);
 * a token without the scope → 403. The `mcp` or `apiKey` switch off → 404.
 * A token's `readOnly` refuses every writing tool; paths outside its `root` do not exist for it
 * (reads answer "not found", listings leave them out, writes are refused).
 *
 * Methods: `initialize`, `ping`, `tools/list`, `tools/call`; notifications are accepted and ignored.
 * Tool results keep the legacy shape: one text block holding the Open API JSON body (or the legacy
 * error text with `isError: true`). Clients that send `MCP-Protocol-Version: 2025-06-18` or newer
 * also get `structuredContent` for object results up to 1 MiB of JSON.
 */

/** Newest first. Unknown requested versions fall back to the first entry. */
export const MCP_PROTOCOL_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const
export type McpProtocolVersion = (typeof MCP_PROTOCOL_VERSIONS)[number]
export const MCP_LATEST_PROTOCOL_VERSION: McpProtocolVersion =
  MCP_PROTOCOL_VERSIONS[0]
/** The version assumed when a client sends no `MCP-Protocol-Version` header (spec default). */
export const MCP_DEFAULT_HEADER_VERSION: McpProtocolVersion = "2025-03-26"
/** First version with `structuredContent` in tool results. */
export const MCP_STRUCTURED_CONTENT_SINCE: McpProtocolVersion = "2025-06-18"

export const MCP_SERVER_NAME = "davflare"
export const MCP_SERVER_VERSION = "2.0.0"

/** Inline limit for downloads, zips and small uploads (one JSON-RPC message). */
export const MCP_MAX_BYTES = 1024 * 1024
/** `upload` / `push` cap (base64 makes the JSON-RPC body ~34 MB). */
export const MCP_MAX_UPLOAD_BYTES = 25 * 1000 * 1000
/** Part size of the automatic multipart upload above MCP_MAX_BYTES (R2: ≥ 5 MiB except the last). */
export const MCP_UPLOAD_PART_SIZE = 5 * 1024 * 1024
/** Default (and maximum) `partSize` of paged `download` / `zip` / `pull`. */
export const MCP_DOWNLOAD_PART_SIZE = MCP_MAX_BYTES
/** `image_upload` cap (same as /api/images). */
export const MCP_MAX_IMAGE_BYTES = 20 * 1024 * 1024
/** Requests per JSON-RPC batch. */
export const MCP_MAX_BATCH = 50

/* ------------------------------------------------------------------------------------------ */
/* JSON-RPC 2.0                                                                                */

export type JsonRpcId = string | number | null

export const JSON_RPC_ERRORS = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
} as const

export interface JsonRpcRequest {
  jsonrpc: "2.0"
  /** Absent for notifications. */
  id?: JsonRpcId
  method: string
  params?: unknown
}

export interface JsonRpcError {
  code: number
  message: string
  data?: unknown
}

export type JsonRpcResponse<T = unknown> =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: T }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: JsonRpcError }

/* ------------------------------------------------------------------------------------------ */
/* MCP                                                                                         */

export interface McpServerInfo {
  name: string
  title?: string
  version: string
}

export interface McpInitializeResult {
  protocolVersion: McpProtocolVersion
  capabilities: { tools: Record<string, never> }
  serverInfo: McpServerInfo
  instructions?: string
}

/** Hints for clients (MCP 2025-03-26+); the defaults when absent are false/true/false/true. */
export interface McpToolAnnotations {
  title?: string
  readOnlyHint: boolean
  destructiveHint: boolean
  idempotentHint: boolean
  openWorldHint: boolean
}

/** The subset of JSON Schema the tool catalog uses. */
export interface McpJsonSchema {
  type?: "object" | "string" | "number" | "boolean" | "array"
  description?: string
  default?: unknown
  enum?: readonly string[]
  minimum?: number
  maximum?: number
  properties?: Record<string, McpJsonSchema>
  items?: McpJsonSchema
  required?: readonly string[]
}

export interface McpTool {
  name: McpToolName
  title: string
  description: string
  inputSchema: McpJsonSchema & {
    type: "object"
    properties: Record<string, McpJsonSchema>
  }
  annotations: McpToolAnnotations
}

export interface McpToolsListResult {
  tools: McpTool[]
}

export interface McpTextContent {
  type: "text"
  text: string
}

export interface McpToolResult {
  content: McpTextContent[]
  /** Present (true) only for errors, like legacy. */
  isError?: true
  /** The parsed JSON of `content[0].text` for object results (protocol 2025-06-18+). */
  structuredContent?: Record<string, unknown>
}

export interface McpToolCallParams {
  name: string
  /** An object; a JSON string is accepted too (legacy). */
  arguments?: Record<string, unknown> | string
}

/** The 25 tools, in catalog order (legacy MCP_TOOL_NAMES). */
export const MCP_TOOL_NAMES = [
  "list",
  "upload",
  "download",
  "zip",
  "mkdir",
  "delete",
  "search",
  "move",
  "copy",
  "stat",
  "share_create",
  "share_list",
  "share_revoke",
  "trash_list",
  "trash_restore",
  "trash_empty",
  "sites_list",
  "sites_config",
  "sites_delete",
  "pull",
  "push",
  "publish_site",
  "image_upload",
  "image_list",
  "image_delete",
] as const
export type McpToolName = (typeof MCP_TOOL_NAMES)[number]

/* ------------------------------------------------------------------------------------------ */
/* Tool arguments (what clients send) and the JSON in their text results                     */

export type McpContentEncoding = "utf8" | "base64"

export interface McpToolArguments {
  /** → ListResponse. Without `limit` the whole folder. */
  list: { path?: string; limit?: number; cursor?: string }
  /** → UploadResponse (≤ 1 MiB) or MultipartCompleteResponse (multipart, always overwrites). */
  upload: {
    path?: string
    name: string
    content: string
    encoding?: McpContentEncoding
    overwrite?: boolean
  }
  /** → McpDownloadInline, or McpDownloadPart with `part` / `partSize`. */
  download: { path: string; part?: number; partSize?: number }
  /** → McpZipInline, or McpZipPart with `part` / `partSize`. */
  zip: { path: string; part?: number; partSize?: number }
  mkdir: { path: string }
  /** Soft delete (trash) unless `hard`. → DeleteResponse */
  delete: { path: string; hard?: boolean }
  /** → SearchResponse (limit 1–500, default 100). */
  search: { query: string; limit?: number; cursor?: string }
  move: { from: string; to: string; overwrite?: boolean }
  copy: { from: string; to: string; overwrite?: boolean }
  stat: { path: string }
  share_create: { path: string; extractCode?: string; expiresInHours?: number }
  share_list: Record<string, never>
  /** → text "HTTP 204" */
  share_revoke: { token: string }
  trash_list: Record<string, never>
  trash_restore: { trashKey?: string; trashKeys?: string[] }
  /** No keys: empty the whole trash. → text "HTTP 204" */
  trash_empty: { trashKeys?: string[] }
  /** `stats` defaults to true. */
  sites_list: { stats?: boolean }
  sites_config: { slug: string; spa: boolean }
  sites_delete: { slug: string; purge?: boolean }
  /** → McpPullResult */
  pull: { agent?: string; project?: string; type?: McpAgentLayoutType }
  /** → McpPushResult */
  push: {
    agent?: string
    project?: string
    files: Array<{
      path: string
      content: string
      encoding?: McpContentEncoding
    }>
  }
  /** → McpPublishSiteResult */
  publish_site: { slug: string; source: string }
  /** `encoding` defaults to base64. → HostedImage */
  image_upload: {
    name: string
    content: string
    encoding?: McpContentEncoding
    contentType?: string
  }
  image_list: Record<string, never>
  image_delete: { id: string }
}

export interface McpDownloadInline {
  path: string
  size: number
  contentType: string
  encoding: McpContentEncoding
  content: string
  note?: string
}

export interface McpDownloadPart {
  path: string
  size: number
  part: number
  totalParts: number
  offset: number
  length: number
  encoding: "base64"
  content: string
}

export interface McpZipInline {
  path: string
  filename: string
  size: number
  contentType: string
  encoding: "base64"
  content: string
  note: string
}

export interface McpZipPart extends Omit<McpZipInline, "note"> {
  part: number
  totalParts: number
  offset: number
  length: number
}

export type McpAgentLayer = "project" | "agent" | "global"
export type McpAgentLayoutType = "skills" | "rules" | "mcp"

export interface McpPulledFile {
  key: string
  size: number
  layer: McpAgentLayer
  type: McpAgentLayoutType
  /** Path relative to the layer root, e.g. `skills/commit/SKILL.md`. */
  rel: string
  contentType?: string
  encoding?: McpContentEncoding
  content?: string
  /** Paged files (over 1 MiB) carry part 1 plus `part`/`totalParts`/`offset`/`length`/`path`. */
  path?: string
  part?: number
  totalParts?: number
  offset?: number
  length?: number
  /** Why `content` is partial or missing (paged file, or the 8 MiB pull budget is used up). */
  note?: string
}

export interface McpPullResult {
  mergeOrder: McpAgentLayer[]
  mergeHint: string
  layers: Array<{ layer: McpAgentLayer; prefix: string }>
  files: McpPulledFile[]
}

export interface McpPushResult {
  layer: McpAgentLayer
  prefix: string
  uploaded: Array<{ key: string; layer: McpAgentLayer }>
}

export interface McpPublishSiteResult {
  slug: string
  source: string
  copied: number
  files: Array<{ from: string; to: string }>
  /** v2 */
  sitesHost: string | null
}
