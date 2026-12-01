/**
 * COPY and MOVE.
 *
 * Never destructive first: content is copied, then stale entries of an overwritten target are
 * removed, then (MOVE) the source is deleted — an interrupted request leaves extra data, never less.
 * Locks do not travel with the resource (RFC 4918 §7.4); the logical mtime does. COPY only needs the
 * destination's locks to be satisfied (the source is not modified); MOVE needs both trees.
 */
import { META } from "@shared/constants"
import { assertWithinRoot } from "../../core/auth"
import { isInternalKey } from "../../core/paths"
import { directoryMarkerOptions } from "../../core/storage"
import {
  createdResponse,
  davError,
  parseDestination,
  type DavContext,
} from "../context"
import { assertCanWrite, stripLocks } from "../locks"
import {
  assertParentCollection,
  collectTreeOrRefuse,
  refuseLargeTree,
} from "./shared"

export async function handleCopyMove(
  ctx: DavContext,
  move: boolean
): Promise<Response> {
  const { request, url, key: source, storage, principal } = ctx
  const header = request.headers.get("Destination")
  if (header === null) throw davError(400, "Bad Request")
  const destination = parseDestination(header, url)
  if (destination === null) throw davError(400, "Bad Request")
  if (isInternalKey(destination)) throw davError(404, "Not Found")
  if (destination === "" || source === "") throw davError(400, "Bad Request")
  if (destination === source || destination.startsWith(`${source}/`))
    throw davError(400, "Bad Request")
  assertWithinRoot(principal, destination)
  const overwrite =
    (request.headers.get("Overwrite") ?? "T").trim().toUpperCase() !== "F"

  const sourceStat = await storage.stat(source)
  if (!sourceStat) throw davError(404, "Not Found")
  const depth = request.headers.get("Depth") ?? "infinity"
  if (sourceStat.kind === "dir") {
    if (move ? depth !== "infinity" : depth !== "0" && depth !== "infinity")
      throw davError(400, "Bad Request")
  }
  const shallow = sourceStat.kind === "dir" && depth === "0"

  if (move) {
    const sourceTree =
      sourceStat.kind === "dir"
        ? await collectTreeOrRefuse(storage, source)
        : []
    await assertCanWrite(ctx, source, { descendants: sourceTree })
  }
  const destStat = await storage.stat(destination)
  const destTree =
    destStat?.kind === "dir"
      ? await collectTreeOrRefuse(storage, destination)
      : []
  await assertCanWrite(ctx, destination, {
    isRequestUri: false,
    descendants: overwrite ? destTree : [],
  })
  await assertParentCollection(storage, destination)
  if (destStat && !overwrite) throw davError(412, "Precondition Failed")

  if (sourceStat.kind === "file" || shallow) {
    let written: R2Object | null
    if (sourceStat.kind === "file") {
      written = await storage.copyObject(source, destination)
      if (!written) throw davError(404, "Not Found")
    } else {
      const marker = sourceStat.marker
      written = await storage.bucket.put(
        destination,
        new Uint8Array(),
        directoryMarkerOptions(stripLocks(marker?.customMetadata))
      )
    }
    // The destination key now holds the new resource: clear what is left of an overwritten folder,
    // and release the thumbnail of an overwritten file when it changed.
    if (destTree.length > 0) await storage.deleteObjects(destTree)
    if (
      destStat?.kind === "file" &&
      destStat.object.customMetadata?.[META.thumbnail] !==
        written.customMetadata?.[META.thumbnail]
    ) {
      await storage.releaseThumbnailRefs([destStat.object])
    }
    if (move && sourceStat.kind === "file")
      await storage.deleteObjects([sourceStat.object])
  } else {
    try {
      if (move) await storage.moveTree(source, destination, { overwrite: true })
      else await storage.copyTree(source, destination, { overwrite: true })
    } catch (error) {
      throw refuseLargeTree(error)
    }
  }

  const isCollection = sourceStat.kind === "dir"
  return destStat
    ? new Response(null, { status: 204 })
    : createdResponse(destination, isCollection)
}
