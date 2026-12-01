/**
 * DELETE moves files and folders into the trash (the same records as the web app), so a
 * mis-configured sync client is recoverable. Exceptions, deleted for good:
 * - zero-byte files (nothing to recover; lock-null resources, placeholders),
 * - OS/editor droppings: AppleDouble `._*`, `.DS_Store`, `Thumbs.db`, `desktop.ini`,
 *   Office `~$*` and LibreOffice `.~lock.*#` lock files.
 * The root can never be deleted (403); trees over MAX_TREE_OBJECTS are refused with 507 before
 * anything changes; every lock in the subtree must be released or presented first (423).
 */
import { basename } from "../../core/paths"
import { isDirectoryMarker } from "../../core/storage"
import { softDelete } from "../../services/trash"
import { davError, type DavContext } from "../context"
import { assertCanWrite } from "../locks"
import { collectTreeOrRefuse, refuseLargeTree } from "./shared"

const JUNK_NAME =
  /^(?:\._.*|\.ds_store|thumbs\.db|desktop\.ini|~\$.*|\.~lock\..*#)$/i

export function isDisposable(object: R2Object): boolean {
  return (
    !isDirectoryMarker(object) &&
    (object.size === 0 || JUNK_NAME.test(basename(object.key)))
  )
}

export async function handleDelete(ctx: DavContext): Promise<Response> {
  const { key, storage, env } = ctx
  if (key === "") throw davError(403, "Refusing to delete the whole drive")

  const stat = await storage.stat(key)
  if (!stat) throw davError(404, "Not Found")
  const descendants =
    stat.kind === "dir" ? await collectTreeOrRefuse(storage, key) : []
  await assertCanWrite(ctx, key, { descendants })

  if (stat.kind === "file" && isDisposable(stat.object)) {
    await storage.deleteObjects([stat.object])
  } else {
    try {
      await softDelete(env, [key])
    } catch (error) {
      throw refuseLargeTree(error)
    }
  }
  return new Response(null, { status: 204 })
}
