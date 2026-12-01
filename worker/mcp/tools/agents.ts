/**
 * `pull` / `push` over the agents tree (worker/services/agents). Pull returns every file of the
 * selected layers with its content (files over 1 MiB carry their first page, like `download`);
 * push validates every file first, then writes them all into one layer.
 */
import type { McpPulledFile, McpPullResult } from "@shared/api/mcp"
import {
  MCP_DOWNLOAD_PART_SIZE,
  MCP_MAX_BYTES,
  MCP_MAX_UPLOAD_BYTES,
} from "@shared/api/mcp"
import { HttpError } from "../../core/http"
import { isRecord } from "../../core/validate"
import {
  AGENT_MERGE_HINT,
  AGENT_MERGE_ORDER,
  agentPushTarget,
  assertAgentFileAllowed,
  listAgentFiles,
  planAgentLayers,
  pushAgentFiles,
  sanitizeAgentRelPath,
  type AgentFile,
} from "../../services/agents"
import { openFile } from "../../services/files"
import { decodeContent } from "../bytes"
import {
  assertWritable,
  assertWritableKey,
  isInside,
  type ToolContext,
} from "../context"
import {
  has,
  jsonOutput,
  str,
  takeString,
  ToolError,
  type ToolArgs,
  type ToolOutput,
} from "../result"
import { filePage, inlinePayload, UPLOAD_TOO_LARGE } from "./transfer"

/**
 * Bytes inlined per pull. Past this, files are listed without content (read them with
 * `download`), so a large tree cannot exhaust the isolate's memory.
 */
export const PULL_INLINE_BUDGET = 8 * 1024 * 1024

const PAGED_NOTE =
  "File larger than 1 MiB. Use download with part=N to read the rest."
const SKIPPED_NOTE =
  "Not inlined: the pull response is full. Read it with download (part=N above 1 MiB)."

async function pulledFile(
  ctx: ToolContext,
  file: AgentFile,
  budget: { left: number }
): Promise<McpPulledFile> {
  const tags = { layer: file.layer, type: file.type, rel: file.rel }
  const size = file.object.size
  const cost = Math.min(size, MCP_MAX_BYTES)
  if (cost > budget.left)
    return { key: file.key, size, ...tags, note: SKIPPED_NOTE }
  budget.left -= cost
  // Same field order as legacy: the payload first, then the layer tags.
  if (size > MCP_MAX_BYTES) {
    const page = await filePage(
      ctx.env,
      file.key,
      file.key,
      size,
      1,
      MCP_DOWNLOAD_PART_SIZE
    )
    return { ...page, key: file.key, size, note: PAGED_NOTE, ...tags }
  }
  const object = await openFile(ctx.env, file.key)
  const payload = inlinePayload(
    new Uint8Array(await object.arrayBuffer()),
    object.httpMetadata?.contentType ?? ""
  )
  return { key: file.key, ...payload, ...tags }
}

export async function pullTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const plan = planAgentLayers({
    agent: str(args, "agent") || undefined,
    project: str(args, "project") || undefined,
    type: str(args, "type") || undefined,
  })
  const files = await listAgentFiles(ctx.env, plan, {
    visible: (key) => isInside(ctx, key),
  })
  const budget = { left: PULL_INLINE_BUDGET }
  const pulled: McpPulledFile[] = []
  for (const file of files) {
    try {
      pulled.push(await pulledFile(ctx, file, budget))
    } catch (error) {
      if (error instanceof HttpError || error instanceof ToolError)
        throw new ToolError(`${file.key}: ${error.message}`)
      throw error
    }
  }
  const body: McpPullResult = {
    mergeOrder: [...AGENT_MERGE_ORDER],
    mergeHint: AGENT_MERGE_HINT,
    layers: plan.layers,
    files: pulled,
  }
  return jsonOutput(body)
}

export async function pushTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const target = agentPushTarget({
    agent: str(args, "agent") || undefined,
    project: str(args, "project") || undefined,
  })
  if (!Array.isArray(args.files)) throw new ToolError("files is required")
  assertWritable(ctx)

  // Everything is validated before the first write, so a bad entry never leaves half a push behind.
  const files: Array<{ rel: string; bytes: Uint8Array }> = []
  let total = 0
  for (const entry of args.files) {
    if (!isRecord(entry)) throw new ToolError("each file must be an object")
    const rel = sanitizeAgentRelPath(str(entry, "path"))
    if (!has(entry, "content"))
      throw new ToolError(`${rel}: content is required`)
    const decoded = decodeContent(
      takeString(entry, "content"),
      typeof entry.encoding === "string" ? entry.encoding : undefined
    )
    if (!decoded.ok) throw new ToolError(`${rel}: ${decoded.error}`)
    assertAgentFileAllowed(rel, decoded.bytes)
    total += decoded.bytes.byteLength
    if (
      decoded.bytes.byteLength > MCP_MAX_UPLOAD_BYTES ||
      total > MCP_MAX_UPLOAD_BYTES
    )
      throw new ToolError(UPLOAD_TOO_LARGE)
    assertWritableKey(ctx, `${target.prefix}${rel}`)
    files.push({ rel, bytes: decoded.bytes })
  }
  return jsonOutput(await pushAgentFiles(ctx.env, target, files))
}
