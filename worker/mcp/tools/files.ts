/** File tools: list, mkdir, delete, search, move, copy, stat (worker/services/files). */
import { LIST_PAGE_MAX } from "@shared/constants"
import { normalizeFolderPrefix, normalizeKey } from "@shared/paths"
import { badRequest, expectKey, notFound } from "../../core/http"
import { parseIntParam } from "../../core/validate"
import {
  copyEntry,
  deleteEntry,
  listFolder,
  makeDirectory,
  parseMoveInput,
  renameEntry,
  searchLimit,
  searchObjects,
  statEntry,
} from "../../services/files"
import {
  assertReadable,
  assertWritable,
  assertWritableKey,
  canList,
  isInside,
  tokenRoot,
  type ToolContext,
} from "../context"
import {
  jsonOutput,
  optionalBoolean,
  optionalNumber,
  optionalString,
  required,
  str,
  ToolError,
  type ToolArgs,
  type ToolOutput,
} from "../result"

export async function listTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const folder = expectKey(normalizeFolderPrefix(str(args, "path")))
  const dirKey = folder.replace(/\/$/, "")
  let visible: ((key: string) => boolean) | undefined
  if (!isInside(ctx, dirKey)) {
    // An ancestor of a token's root lists only the way down to it.
    if (!canList(ctx, dirKey)) throw notFound("目录不存在")
    visible = (key) => canList(ctx, key)
  }
  const limitArg = optionalNumber(args, "limit")
  let limit: number | null = null
  if (limitArg !== undefined) {
    const parsed = parseIntParam(String(limitArg), 1, LIST_PAGE_MAX)
    if (parsed === undefined)
      throw badRequest(`limit 需为 1-${LIST_PAGE_MAX} 的整数`)
    limit = parsed
  }
  return jsonOutput(
    await listFolder(ctx.env, {
      folder,
      limit,
      cursor: optionalString(args, "cursor") || undefined,
      visible,
    })
  )
}

export async function mkdirTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const path = required(args, "path")
  assertWritable(ctx)
  const key = expectKey(normalizeKey(path))
  assertWritableKey(ctx, key)
  return jsonOutput((await makeDirectory(ctx.env, key)).body)
}

export async function deleteTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const path = required(args, "path")
  const hard = optionalBoolean(args, "hard") === true
  assertWritable(ctx)
  const key = expectKey(normalizeKey(path))
  assertReadable(ctx, key, "文件不存在")
  return jsonOutput(await deleteEntry(ctx.env, key, { soft: !hard }))
}

export async function searchTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const query = str(args, "query").trim()
  if (!query) throw new ToolError("query is required")
  const root = tokenRoot(ctx)
  return jsonOutput(
    await searchObjects(ctx.env, {
      query,
      limit: searchLimit(optionalNumber(args, "limit")),
      cursor: optionalString(args, "cursor") || undefined,
      prefix: root ? `${root}/` : "",
      match: "contains",
    })
  )
}

async function moveOrCopy(
  ctx: ToolContext,
  args: ToolArgs,
  mode: "move" | "copy"
): Promise<ToolOutput> {
  const from = str(args, "from")
  const to = str(args, "to")
  if (!from || !to) throw new ToolError("from and to are required")
  assertWritable(ctx)
  const input = parseMoveInput(
    from,
    to,
    optionalBoolean(args, "overwrite") === true
  )
  assertReadable(ctx, input.from, "文件不存在")
  assertWritableKey(ctx, input.to)
  return jsonOutput(
    mode === "move"
      ? await renameEntry(ctx.env, input)
      : await copyEntry(ctx.env, input)
  )
}

export const moveTool = (ctx: ToolContext, args: ToolArgs) =>
  moveOrCopy(ctx, args, "move")
export const copyTool = (ctx: ToolContext, args: ToolArgs) =>
  moveOrCopy(ctx, args, "copy")

export async function statTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const key = expectKey(normalizeKey(required(args, "path")))
  if (!canList(ctx, key)) throw notFound("文件不存在")
  return jsonOutput(await statEntry(ctx.env, key))
}
