/**
 * WebDAV locks (stored in the locked object's customMetadata, legacy-compatible) and the `If`
 * header (RFC 4918 §10.4).
 *
 * Storage: `lock_records` holds a JSON array of LockDetails. Older objects may carry the legacy
 * single-lock fields (`lock_token`, `lock_owner`, …); they are read and normalised into
 * `lock_records` on the next write. Expired locks are dropped when read.
 *
 * `If` header handling:
 * - The standard form — `(<token> ["etag"]) (Not <DAV:no-lock>)`, optionally tagged with a resource
 *   `<url> (…)` — is evaluated per RFC 4918: the header is true when any list applying to the
 *   resource is true; a list is true when all its conditions are. A false header is 412.
 * - The bare legacy form `If: <token>` (no parentheses) only submits tokens; `<DAV:no-lock>` in it
 *   is always false (412), as the legacy server answered.
 * - Every state token in the header (and `Lock-Token`) counts as submitted for lock checks (423).
 */
import { ancestorKeys } from "@shared/paths"
import { mapLimit } from "../core/concurrency"
import type { Storage } from "../core/storage"
import { davError, escapeXml, keyFromDavPath, type DavContext } from "./context"

export const DEFAULT_LOCK_TIMEOUT = 3600
export const MAX_LOCK_TIMEOUT = 365 * 24 * 60 * 60
export const VALID_LOCK_DEPTHS = ["0", "infinity"] as const
export type LockDepth = (typeof VALID_LOCK_DEPTHS)[number]

const LOCK_RECORDS_KEY = "lock_records"
export const LOCK_METADATA_KEYS = [
  "lock_token",
  "lock_owner",
  "lock_scope",
  "lock_depth",
  "lock_timeout",
  "lock_expires_at",
  "lock_root",
  LOCK_RECORDS_KEY,
] as const

export interface LockDetails {
  token: string
  owner: string | undefined
  scope: "exclusive" | "shared"
  depth: LockDepth
  timeout: string
  expiresAt: number
  root: string
}

export const SUPPORTED_LOCK_XML = [
  "<d:lockentry><d:lockscope><d:exclusive /></d:lockscope><d:locktype><d:write /></d:locktype></d:lockentry>",
  "<d:lockentry><d:lockscope><d:shared /></d:lockscope><d:locktype><d:write /></d:locktype></d:lockentry>",
].join("")

// —— lock records ———————————————————————————————————————————————————————————

function normalizeLock(
  raw: Partial<LockDetails> & { token: string },
  now = Date.now()
): LockDetails | null {
  let expiresAt = Number(raw.expiresAt ?? 0)
  if (!Number.isFinite(expiresAt) || expiresAt <= 0)
    expiresAt = now + DEFAULT_LOCK_TIMEOUT * 1000
  if (expiresAt <= now) return null
  return {
    token: raw.token,
    owner: raw.owner,
    scope: raw.scope === "shared" ? "shared" : "exclusive",
    depth: raw.depth === "infinity" ? "infinity" : "0",
    timeout: raw.timeout ?? `Second-${DEFAULT_LOCK_TIMEOUT}`,
    expiresAt,
    root: raw.root ?? "/",
  }
}

/** Active locks stored on an object (records first, legacy single-lock fields as fallback). */
export function readLocks(
  meta: Record<string, string> | undefined
): LockDetails[] {
  const records = meta?.[LOCK_RECORDS_KEY]
  if (records !== undefined) {
    try {
      const parsed: unknown = JSON.parse(records)
      if (Array.isArray(parsed)) {
        return parsed.flatMap((entry: unknown) => {
          if (!entry || typeof entry !== "object") return []
          const candidate = entry as Partial<LockDetails>
          if (typeof candidate.token !== "string") return []
          const lock = normalizeLock(
            candidate as Partial<LockDetails> & { token: string }
          )
          return lock ? [lock] : []
        })
      }
    } catch {
      // malformed lock metadata is ignored
    }
  }
  const token = meta?.lock_token
  if (token === undefined) return []
  const lock = normalizeLock({
    token,
    owner: meta?.lock_owner,
    scope: meta?.lock_scope === "shared" ? "shared" : "exclusive",
    depth: meta?.lock_depth === "infinity" ? "infinity" : "0",
    timeout: meta?.lock_timeout ?? `Second-${DEFAULT_LOCK_TIMEOUT}`,
    expiresAt: Number(meta?.lock_expires_at ?? 0),
    root: meta?.lock_root ?? "/",
  })
  return lock ? [lock] : []
}

export function stripLocks(
  meta: Record<string, string> | undefined
): Record<string, string> {
  const result = { ...meta }
  for (const key of LOCK_METADATA_KEYS) delete result[key]
  return result
}

export function withLocks(
  meta: Record<string, string> | undefined,
  locks: readonly LockDetails[]
): Record<string, string> {
  const result = stripLocks(meta)
  if (locks.length > 0) result[LOCK_RECORDS_KEY] = JSON.stringify(locks)
  return result
}

/** Metadata to carry across a body rewrite: everything, with active locks normalised and expired ones dropped. */
export function preservedMetadata(
  meta: Record<string, string> | undefined
): Record<string, string> {
  return withLocks(meta, readLocks(meta))
}

export function lockDiscoveryXml(locks: readonly LockDetails[]): string {
  return locks
    .map(
      (lock) =>
        `<d:activelock><d:locktype><d:write /></d:locktype><d:lockscope><d:${lock.scope} /></d:lockscope><d:depth>${lock.depth}</d:depth>${lock.owner ? `<d:owner>${escapeXml(lock.owner)}</d:owner>` : ""}<d:timeout>${escapeXml(lock.timeout)}</d:timeout><d:locktoken><d:href>urn:uuid:${escapeXml(lock.token)}</d:href></d:locktoken><d:lockroot><d:href>${escapeXml(lock.root)}</d:href></d:lockroot></d:activelock>`
    )
    .join("")
}

export function parseTimeout(
  header: string | null,
  now = Date.now()
): { timeout: string; expiresAt: number } {
  if (header !== null) {
    for (const item of header.split(",").map((value) => value.trim())) {
      if (item.toLowerCase() === "infinite") {
        return { timeout: "Infinite", expiresAt: now + MAX_LOCK_TIMEOUT * 1000 }
      }
      const seconds = Number(/^Second-(\d+)$/i.exec(item)?.[1] ?? NaN)
      if (Number.isFinite(seconds) && seconds > 0) {
        const bounded = Math.min(seconds, MAX_LOCK_TIMEOUT)
        return { timeout: `Second-${bounded}`, expiresAt: now + bounded * 1000 }
      }
    }
  }
  return {
    timeout: `Second-${DEFAULT_LOCK_TIMEOUT}`,
    expiresAt: now + DEFAULT_LOCK_TIMEOUT * 1000,
  }
}

export function determineLockDepth(
  isCollection: boolean,
  depthHeader: LockDepth | null
): LockDepth {
  if (isCollection) return depthHeader ?? "infinity"
  return depthHeader === "infinity" ? "infinity" : "0"
}

export function normalizeLockToken(raw: string): string {
  return raw
    .trim()
    .replace(/^<|>$/g, "")
    .replace(/^(?:urn:uuid:|opaquelocktoken:)/, "")
}

export function extractLockOwner(body: string): string | undefined {
  const owner =
    /<(?:[A-Za-z_][\w.-]*:)?owner(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?owner>/i.exec(
      body
    )?.[1]
  const trimmed = owner?.trim()
  return trimmed ? trimmed : undefined
}

/** Lock state and lock-discovery properties cannot be set through PROPPATCH. */
export function isProtectedProperty(localName: string): boolean {
  return (
    (LOCK_METADATA_KEYS as readonly string[]).includes(localName) ||
    localName === "supportedlock" ||
    localName === "lockdiscovery"
  )
}

// —— If header ——————————————————————————————————————————————————————————————

export type IfCondition =
  | { not: boolean; kind: "token"; value: string }
  | { not: boolean; kind: "etag"; value: string }

export interface IfList {
  /** Resource tag (absolute URL or path), or null for an untagged list. */
  resource: string | null
  conditions: IfCondition[]
}

export interface ParsedIf {
  /** Standard RFC form with condition lists. */
  lists: IfList[]
  /** Bare legacy form `If: <token> <token>` (no parentheses): tokens only, no conditions. */
  bareTokens: string[]
}

const NO_LOCK = "DAV:no-lock"

/** Parse an `If` header. Returns null when it is malformed (→ 400). */
export function parseIfHeader(value: string): ParsedIf | null {
  const input = value.trim()
  if (input === "") return { lists: [], bareTokens: [] }
  if (!input.includes("(")) {
    const tokens = [...input.matchAll(/<([^>]*)>/g)].map((match) =>
      match[1]!.trim()
    )
    const rest = input.replace(/<[^>]*>/g, "").trim()
    if (tokens.length === 0 || rest !== "") return null
    return { lists: [], bareTokens: tokens }
  }

  const lists: IfList[] = []
  let resource: string | null = null
  let sawTagged = false
  let sawUntagged = false
  let index = 0
  const skipSpace = () => {
    while (index < input.length && /\s/.test(input[index]!)) index++
  }
  const readUntil = (close: string): string | null => {
    const end = input.indexOf(close, index)
    if (end < 0) return null
    const text = input.slice(index, end)
    index = end + 1
    return text
  }

  while (true) {
    skipSpace()
    if (index >= input.length) break
    const ch = input[index]!
    if (ch === "<") {
      index++
      const tag = readUntil(">")
      if (tag === null) return null
      resource = tag.trim()
      sawTagged = true
      continue
    }
    if (ch !== "(") return null
    index++
    const conditions: IfCondition[] = []
    while (true) {
      skipSpace()
      if (index >= input.length) return null
      if (input[index] === ")") {
        index++
        break
      }
      let not = false
      if (/^not\b/i.test(input.slice(index))) {
        not = true
        index += 3
        skipSpace()
      }
      const open = input[index]
      if (open === "<") {
        index++
        const token = readUntil(">")
        if (token === null) return null
        conditions.push({ not, kind: "token", value: token.trim() })
      } else if (open === "[") {
        index++
        const etag = readUntil("]")
        if (etag === null) return null
        conditions.push({ not, kind: "etag", value: etag.trim() })
      } else {
        return null
      }
    }
    if (conditions.length === 0) return null
    if (resource === null) sawUntagged = true
    lists.push({ resource, conditions })
  }
  // Tagged and untagged lists cannot be mixed (RFC 4918 §10.4.2).
  if (sawTagged && sawUntagged) return null
  if (lists.length === 0) return null
  return { lists, bareTokens: [] }
}

/** Lock tokens the client presented (If header state tokens + Lock-Token), normalised. */
export function submittedTokens(
  request: Request,
  parsed: ParsedIf | null
): Set<string> {
  const tokens = new Set<string>()
  const direct = request.headers.get("Lock-Token")
  if (direct) tokens.add(normalizeLockToken(direct))
  if (parsed) {
    for (const token of parsed.bareTokens) tokens.add(normalizeLockToken(token))
    for (const list of parsed.lists) {
      for (const condition of list.conditions) {
        if (condition.kind === "token")
          tokens.add(normalizeLockToken(condition.value))
      }
    }
  }
  tokens.delete(NO_LOCK)
  tokens.delete("")
  return tokens
}

function normalizeEtag(raw: string): string {
  return raw.trim().replace(/^W\//, "").replace(/^"|"$/g, "")
}

/** Lock state of one resource: the object, its own locks and depth-infinity locks inherited from ancestors. */
export interface LockState {
  key: string
  object: R2Object | null
  own: LockDetails[]
  /** Depth-infinity locks on ancestors, grouped per ancestor (closest last). */
  inherited: Array<{ key: string; locks: LockDetails[] }>
}

export async function loadLockState(
  storage: Storage,
  key: string
): Promise<LockState> {
  if (key === "") return { key, object: null, own: [], inherited: [] }
  const ancestors = ancestorKeys(key)
  const objects = await mapLimit([...ancestors, key], 6, (candidate) =>
    storage.head(candidate)
  )
  const object = objects[objects.length - 1] ?? null
  const inherited = ancestors.flatMap((ancestor, index) => {
    const locks = readLocks(objects[index]?.customMetadata).filter(
      (lock) => lock.depth === "infinity"
    )
    return locks.length > 0 ? [{ key: ancestor, locks }] : []
  })
  return { key, object, own: readLocks(object?.customMetadata), inherited }
}

function tagMatches(tag: string, key: string, requestUrl: URL): boolean {
  try {
    const url = new URL(tag, requestUrl)
    return keyFromDavPath(url.pathname)?.key === key
  } catch {
    return false
  }
}

/**
 * Evaluate the parsed header for one resource. Untagged lists apply to the Request-URI only;
 * tagged lists apply to the resource they name. No applicable list ⇒ true.
 */
export function evaluateIf(
  parsed: ParsedIf,
  state: LockState,
  isRequestUri: boolean,
  requestUrl: URL
): boolean {
  if (parsed.bareTokens.length > 0) {
    return !(
      isRequestUri && parsed.bareTokens.some((token) => token === NO_LOCK)
    )
  }
  const applicable = parsed.lists.filter((list) =>
    list.resource === null
      ? isRequestUri
      : tagMatches(list.resource, state.key, requestUrl)
  )
  if (applicable.length === 0) return true
  const covering = new Set(
    [...state.own, ...state.inherited.flatMap((group) => group.locks)].map(
      (lock) => lock.token
    )
  )
  const etags = state.object
    ? [
        normalizeEtag(state.object.httpEtag ?? state.object.etag),
        state.object.etag,
      ]
    : []
  return applicable.some((list) =>
    list.conditions.every((condition) => {
      let result: boolean
      if (condition.kind === "token") {
        result =
          condition.value !== NO_LOCK &&
          covering.has(normalizeLockToken(condition.value))
      } else {
        result =
          state.object !== null &&
          etags.includes(normalizeEtag(condition.value))
      }
      return condition.not ? !result : result
    })
  )
}

const parsedIfCache = new WeakMap<Request, ParsedIf | null>()

/** The request's parsed If header (null when absent). Throws 400 when malformed. */
export function requestIf(request: Request): ParsedIf | null {
  if (parsedIfCache.has(request)) return parsedIfCache.get(request)!
  const header = request.headers.get("If")
  let parsed: ParsedIf | null = null
  if (header !== null) {
    parsed = parseIfHeader(header)
    if (parsed === null) throw davError(400, "Bad Request")
  }
  parsedIfCache.set(request, parsed)
  return parsed
}

export interface WriteCheckOptions {
  /** The resource is the Request-URI (untagged If lists apply to it). Default true. */
  isRequestUri?: boolean
  /** Pre-collected descendants whose locks must also be satisfied (DELETE, MOVE source, overwritten target). */
  descendants?: readonly R2Object[]
  /** A shared LOCK request ignores existing shared locks on the target itself. */
  ignoreSharedLocksOnTarget?: boolean
}

/**
 * Preconditions for modifying `key`: the If header must hold (else 412) and every lock covering the
 * resource — its own, depth-infinity locks on ancestors and locks on given descendants — must be
 * matched by a submitted token (else 423). Returns the loaded lock state.
 */
export async function assertCanWrite(
  ctx: DavContext,
  key: string,
  options: WriteCheckOptions = {}
): Promise<LockState> {
  const state = await loadLockState(ctx.storage, key)
  const parsed = requestIf(ctx.request)
  if (
    parsed &&
    !evaluateIf(parsed, state, options.isRequestUri ?? true, ctx.url)
  ) {
    throw davError(412, "Precondition Failed")
  }
  const tokens = submittedTokens(ctx.request, parsed)
  const satisfied = (locks: readonly LockDetails[]) =>
    locks.length === 0 || locks.some((lock) => tokens.has(lock.token))
  const own = options.ignoreSharedLocksOnTarget
    ? state.own.filter((lock) => lock.scope !== "shared")
    : state.own
  if (!satisfied(own)) throw davError(423, "Locked")
  for (const group of state.inherited) {
    if (!satisfied(group.locks)) throw davError(423, "Locked")
  }
  for (const object of options.descendants ?? []) {
    if (!satisfied(readLocks(object.customMetadata)))
      throw davError(423, "Locked")
  }
  return state
}

/** The lock (on the resource or a depth-infinity lock on an ancestor) named by a submitted token. */
export function findSubmittedLock(
  state: LockState,
  tokens: ReadonlySet<string>
): { key: string; lock: LockDetails } | null {
  const own = state.own.find((lock) => tokens.has(lock.token))
  if (own && state.object) return { key: state.key, lock: own }
  for (const group of [...state.inherited].reverse()) {
    const lock = group.locks.find((candidate) => tokens.has(candidate.token))
    if (lock) return { key: group.key, lock }
  }
  return null
}
