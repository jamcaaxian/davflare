/** Share links and trash: share_create/list/revoke, trash_list/restore/empty. */
import { normalizeKey } from "@shared/paths"
import { badRequest } from "../../core/http"
import {
  createShareForKey,
  listShares,
  loadShare,
  revokeShare,
} from "../../services/shares"
import {
  deleteTrashEntries,
  emptyTrash,
  listTrash,
  purgeTrashEntries,
  restoreTrash,
} from "../../services/trash"
import {
  assertReadable,
  assertWritable,
  isInside,
  tokenRoot,
  type ToolContext,
} from "../context"
import {
  jsonOutput,
  noContentOutput,
  optionalNumber,
  required,
  str,
  ToolError,
  type ToolArgs,
  type ToolOutput,
} from "../result"

export async function shareCreateTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const path = required(args, "path")
  assertWritable(ctx)
  const normalized = normalizeKey(path)
  if (!normalized.ok) throw badRequest()
  assertReadable(ctx, normalized.key, "File not found")
  return jsonOutput(
    await createShareForKey(
      ctx.env,
      {
        key: normalized.key,
        expiresInHours: optionalNumber(args, "expiresInHours"),
        extractCode: str(args, "extractCode") || undefined,
      },
      ctx.origin
    )
  )
}

export async function shareListTool(ctx: ToolContext): Promise<ToolOutput> {
  const shares = await listShares(ctx.env.BUCKET, ctx.origin)
  return jsonOutput(shares.filter((share) => isInside(ctx, share.key)))
}

export async function shareRevokeTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const token = required(args, "token")
  assertWritable(ctx)
  if (tokenRoot(ctx)) {
    // A link outside the root does not exist for this token: revoking it changes nothing.
    const record = await loadShare(ctx.env.BUCKET, token)
    if (record && !isInside(ctx, record.key)) return noContentOutput()
  }
  await revokeShare(ctx.env.BUCKET, token)
  return noContentOutput()
}

export async function trashListTool(ctx: ToolContext): Promise<ToolOutput> {
  const { items, expired } = await listTrash(ctx.env, { root: tokenRoot(ctx) })
  if (expired.length > 0) ctx.background(purgeTrashEntries(ctx.env, expired))
  return jsonOutput(items)
}

function trashKeyList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
}

export async function trashRestoreTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const keys: string[] = []
  const single = str(args, "trashKey").trim()
  if (single) keys.push(single)
  keys.push(...trashKeyList(args.trashKeys))
  if (keys.length === 0)
    throw new ToolError("trashKey or trashKeys is required")
  assertWritable(ctx)
  return jsonOutput(await restoreTrash(ctx.env, keys, { root: tokenRoot(ctx) }))
}

export async function trashEmptyTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const listed = Array.isArray(args.trashKeys) && args.trashKeys.length > 0
  const keys = trashKeyList(args.trashKeys)
  if (listed && keys.length === 0)
    throw new ToolError("trashKeys must be non-empty strings")
  assertWritable(ctx)
  if (listed) await deleteTrashEntries(ctx.env, keys, { root: tokenRoot(ctx) })
  else await emptyTrash(ctx.env, { root: tokenRoot(ctx) })
  return noContentOutput()
}
