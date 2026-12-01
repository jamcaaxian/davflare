/**
 * LOCK and UNLOCK. Locks live in the locked object's customMetadata (legacy format). Writes are
 * conditional metadata rewrites with the logical mtime pinned; a concurrent write wins and we retry.
 *
 * - LOCK with a body creates a lock (201; on an unmapped URL an empty resource is created first).
 * - LOCK without a body refreshes the lock named by a submitted token — on the resource or a
 *   depth-infinity lock on an ancestor ("indirect refresh") — and answers 200.
 * - UNLOCK removes the lock named by `Lock-Token` (also when it is inherited from an ancestor).
 */
import { isDirectoryMarker, type Storage } from "../../core/storage"
import {
  createdResponse,
  davError,
  resourceHref,
  xmlResponse,
  type DavContext,
} from "../context"
import {
  assertCanWrite,
  determineLockDepth,
  extractLockOwner,
  findSubmittedLock,
  lockDiscoveryXml,
  loadLockState,
  normalizeLockToken,
  parseTimeout,
  readLocks,
  requestIf,
  submittedTokens,
  VALID_LOCK_DEPTHS,
  withLocks,
  type LockDepth,
  type LockDetails,
} from "../locks"
import { assertParentCollection } from "./shared"

const MAX_ATTEMPTS = 3
const SHARED_RE = /<(?:[A-Za-z_][\w.-]*:)?shared(?:\s[^>]*)?\/?>/i
const WRITE_RE = /<(?:[A-Za-z_][\w.-]*:)?write(?:\s[^>]*)?\/?>/i

/** Conditionally rewrite the lock list of `key`; `update` returns the new list or throws. */
async function rewriteLocks(
  storage: Storage,
  key: string,
  update: (locks: LockDetails[], object: R2Object) => LockDetails[]
): Promise<LockDetails[]> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const object = await storage.head(key)
    if (!object) throw davError(404, "Not Found")
    const next = update(readLocks(object.customMetadata), object)
    const written = await storage.rewriteMetadata(
      key,
      (meta) => withLocks(meta, next),
      { expected: object }
    )
    if (written) return next
  }
  throw davError(409, "Conflict")
}

function lockResponse(
  locks: readonly LockDetails[],
  token: string,
  status: 200 | 201,
  location?: Response
): Response {
  const body = `<?xml version="1.0" encoding="utf-8"?>
<d:prop xmlns:d="DAV:"><d:lockdiscovery>${lockDiscoveryXml(locks)}</d:lockdiscovery></d:prop>`
  const headers = new Headers({ "Lock-Token": `<urn:uuid:${token}>` })
  const locationHeader = location?.headers.get("Location")
  if (locationHeader) headers.set("Location", locationHeader)
  return xmlResponse(body, status, headers)
}

export async function handleLock(ctx: DavContext): Promise<Response> {
  const { request, key, storage } = ctx
  if (key === "") throw davError(400, "Bad Request")
  const depthHeader = request.headers.get("Depth")
  if (
    depthHeader !== null &&
    !(VALID_LOCK_DEPTHS as readonly string[]).includes(depthHeader)
  ) {
    throw davError(400, "Bad Request")
  }
  const { timeout, expiresAt } = parseTimeout(request.headers.get("Timeout"))
  const body = await request.text()
  const shared = SHARED_RE.test(body)
  if (body !== "" && !WRITE_RE.test(body)) throw davError(400, "Bad Request")
  const owner = extractLockOwner(body)
  const state = await assertCanWrite(ctx, key, {
    ignoreSharedLocksOnTarget: body !== "" && shared,
  })
  const tokens = submittedTokens(request, requestIf(request))

  // Refresh: no body, and a submitted token names a lock covering the resource.
  if (body === "") {
    const match = findSubmittedLock(state, tokens)
    if (match) {
      let refreshed: LockDetails | undefined
      const locks = await rewriteLocks(
        storage,
        match.key,
        (current, object) => {
          const existing = current.find(
            (lock) => lock.token === match.lock.token
          )
          if (!existing) throw davError(412, "Precondition Failed")
          refreshed = {
            ...existing,
            owner: owner ?? existing.owner,
            depth:
              depthHeader === null
                ? existing.depth
                : (depthHeader as LockDepth),
            timeout,
            expiresAt,
            root: resourceHref(match.key, isDirectoryMarker(object)),
          }
          return current.map((lock) =>
            lock.token === existing.token ? refreshed! : lock
          )
        }
      )
      return lockResponse(locks, refreshed!.token, 200)
    }
    if (!state.object) throw davError(400, "Bad Request")
  }

  const token = crypto.randomUUID()
  const scope: LockDetails["scope"] = shared ? "shared" : "exclusive"

  // Unmapped URL: create an empty resource that carries the lock (one write).
  if (!state.object) {
    const implied = await storage.hasChildren(key)
    if (!implied) {
      await assertParentCollection(storage, key)
      if (ctx.trailingSlash) throw davError(409, "Conflict")
    }
    const lock: LockDetails = {
      token,
      owner,
      scope,
      depth: determineLockDepth(implied, depthHeader as LockDepth | null),
      timeout,
      expiresAt,
      root: resourceHref(key, implied),
    }
    await storage.bucket.put(
      key,
      new Uint8Array(),
      implied
        ? {
            httpMetadata: { contentType: "application/x-directory" },
            customMetadata: withLocks({ resourcetype: "<collection />" }, [
              lock,
            ]),
          }
        : { customMetadata: withLocks({}, [lock]) }
    )
    return lockResponse([lock], token, 201, createdResponse(key, implied))
  }

  const isCollection = isDirectoryMarker(state.object)
  const lock: LockDetails = {
    token,
    owner,
    scope,
    depth: determineLockDepth(isCollection, depthHeader as LockDepth | null),
    timeout,
    expiresAt,
    root: resourceHref(key, isCollection),
  }
  const locks = await rewriteLocks(storage, key, (current) => {
    if (
      scope === "exclusive"
        ? current.length > 0
        : current.some((existing) => existing.scope === "exclusive")
    ) {
      throw davError(423, "Locked")
    }
    return [...current, lock]
  })
  return lockResponse(locks, token, 201, createdResponse(key, isCollection))
}

export async function handleUnlock(ctx: DavContext): Promise<Response> {
  const { request, key, storage } = ctx
  const initial = await loadLockState(storage, key)
  if (!initial.object) throw davError(404, "Not Found")
  const header = request.headers.get("Lock-Token")
  if (header === null) throw davError(400, "Bad Request")
  const state = await assertCanWrite(ctx, key)
  const token = normalizeLockToken(header)
  const owner = findSubmittedLock(state, new Set([token]))
  if (!owner) throw davError(409, "Conflict")
  await rewriteLocks(storage, owner.key, (current) =>
    current.filter((lock) => lock.token !== token)
  )
  return new Response(null, { status: 204 })
}
