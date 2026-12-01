/**
 * Access tokens (legacy "API keys"). Records: `_$flaredrive$/apikeys/{id}.json` (format unchanged,
 * optional v2 fields). Lookup is O(1) through `_$flaredrive$/apikey-index/{keyHash}` → `{ id }`.
 * Legacy keys have no index entry: the first miss scans all records once, indexes every one of them
 * and writes `apikey-index/.complete`; after that a miss means "invalid key" without a scan.
 */
import {
  LEGACY_TOKEN_SCOPES,
  TOKEN_SCOPES,
  type TokenKind,
  type TokenScope,
  type TokenSummary,
} from "@shared/api/tokens"
import { R2_KEYS } from "@shared/constants"
import { TtlCache } from "../cache"
import { DEFAULT_CONCURRENCY, mapLimit } from "../concurrency"
import { randomHex, sha256Hex, timingSafeEqualHex } from "../security"

export interface StoredToken {
  id: string
  name: string
  prefix: string
  keyHash: string
  createdAt: string
  expiresAt: string | null
  createdBy?: string
  lastUsedAt?: string | null
  scopes?: TokenScope[]
  readOnly?: boolean
  root?: string | null
  kind?: TokenKind
}

/** A record plus the R2 etag it was read at (for conditional writes). */
export interface LoadedToken {
  record: StoredToken
  etag: string
}

const INDEX_COMPLETE_KEY = `${R2_KEYS.apiKeyIndex}.complete`
const LAST_USED_INTERVAL_MS = 60 * 60 * 1000

const lookupCache = new TtlCache<string, LoadedToken | null>(60_000, 1_000)
const indexCompleteCache = new TtlCache<"complete", boolean>(60_000, 1)

export function tokenRecordKey(id: string): string {
  return `${R2_KEYS.apiKeys}${id}.json`
}

export function tokenIndexKey(keyHash: string): string {
  return `${R2_KEYS.apiKeyIndex}${keyHash}`
}

export function effectiveScopes(record: StoredToken): TokenScope[] {
  if (!Array.isArray(record.scopes)) return [...LEGACY_TOKEN_SCOPES]
  return record.scopes.filter((scope): scope is TokenScope =>
    TOKEN_SCOPES.includes(scope)
  )
}

export function isTokenExpired(record: StoredToken, now = Date.now()): boolean {
  if (!record.expiresAt) return false
  const ts = Date.parse(record.expiresAt)
  return Number.isFinite(ts) && ts <= now
}

export function toTokenSummary(record: StoredToken): TokenSummary {
  return {
    id: record.id,
    name: record.name,
    prefix: record.prefix,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt ?? null,
    createdBy: record.createdBy || null,
    lastUsedAt: record.lastUsedAt || null,
    scopes: effectiveScopes(record),
    readOnly: record.readOnly === true,
    root: record.root || null,
    kind: record.kind === "device" ? "device" : "api",
  }
}

async function readRecord(
  bucket: R2Bucket,
  key: string
): Promise<LoadedToken | null> {
  const object = await bucket.get(key)
  if (object === null) return null
  try {
    const record = (await object.json()) as StoredToken
    if (!record || typeof record !== "object" || typeof record.id !== "string")
      return null
    return { record, etag: object.etag }
  } catch {
    return null
  }
}

/** Every readable record (broken JSON and non-.json objects are skipped, like legacy). */
export async function listTokens(bucket: R2Bucket): Promise<LoadedToken[]> {
  const keys: string[] = []
  let cursor: string | undefined
  do {
    const listing = await bucket.list({ prefix: R2_KEYS.apiKeys, cursor })
    for (const object of listing.objects)
      if (object.key.endsWith(".json")) keys.push(object.key)
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  const loaded = await mapLimit(keys, DEFAULT_CONCURRENCY, (key) =>
    readRecord(bucket, key)
  )
  return loaded.filter((token): token is LoadedToken => token !== null)
}

async function writeIndex(
  bucket: R2Bucket,
  record: StoredToken
): Promise<void> {
  if (!record.keyHash) return
  await bucket.put(
    tokenIndexKey(record.keyHash),
    JSON.stringify({ id: record.id }),
    {
      httpMetadata: { contentType: "application/json" },
    }
  )
}

async function isIndexComplete(bucket: R2Bucket): Promise<boolean> {
  return indexCompleteCache.getOrLoad(
    "complete",
    async () => (await bucket.head(INDEX_COMPLETE_KEY)) !== null
  )
}

/** Find a token by its raw value. Expiry is NOT checked here (see `isTokenExpired`). */
export async function findToken(
  bucket: R2Bucket,
  rawKey: string
): Promise<LoadedToken | null> {
  if (!rawKey) return null
  const keyHash = await sha256Hex(rawKey)
  return lookupCache.getOrLoad(keyHash, async () => {
    const index = await bucket.get(tokenIndexKey(keyHash))
    if (index !== null) {
      let id: unknown
      try {
        id = ((await index.json()) as { id?: unknown }).id
      } catch {
        id = undefined
      }
      if (typeof id === "string") {
        const loaded = await readRecord(bucket, tokenRecordKey(id))
        if (loaded && timingSafeEqualHex(loaded.record.keyHash ?? "", keyHash))
          return loaded
      }
      // A dangling index entry (record deleted out of band): drop it.
      await bucket.delete(tokenIndexKey(keyHash))
      return null
    }
    if (await isIndexComplete(bucket)) return null
    return backfillIndex(bucket, keyHash)
  })
}

/** One-time scan for legacy records: index all of them, mark the index complete, return the match. */
async function backfillIndex(
  bucket: R2Bucket,
  keyHash: string
): Promise<LoadedToken | null> {
  const all = await listTokens(bucket)
  await mapLimit(all, DEFAULT_CONCURRENCY, (token) =>
    writeIndex(bucket, token.record)
  )
  await bucket.put(INDEX_COMPLETE_KEY, new Date().toISOString())
  indexCompleteCache.set("complete", true)
  return (
    all.find((token) =>
      timingSafeEqualHex(token.record.keyHash ?? "", keyHash)
    ) ?? null
  )
}

export function generateRawKey(): string {
  return `fd_${randomHex(32)}`
}

export async function createToken(
  bucket: R2Bucket,
  input: {
    name: string
    rawKey: string
    expiresAt: string | null
    createdBy: string
    scopes?: TokenScope[]
    readOnly?: boolean
    root?: string | null
    kind?: TokenKind
  }
): Promise<StoredToken> {
  const record: StoredToken = {
    id: crypto.randomUUID().replace(/-/g, ""),
    name: input.name,
    prefix: input.rawKey.slice(0, Math.min(8, input.rawKey.length)),
    keyHash: await sha256Hex(input.rawKey),
    createdAt: new Date().toISOString(),
    expiresAt: input.expiresAt,
    createdBy: input.createdBy,
    lastUsedAt: null,
    ...(input.scopes ? { scopes: input.scopes } : {}),
    ...(input.readOnly ? { readOnly: true } : {}),
    ...(input.root ? { root: input.root } : {}),
    ...(input.kind ? { kind: input.kind } : {}),
  }
  await bucket.put(tokenRecordKey(record.id), JSON.stringify(record), {
    httpMetadata: { contentType: "application/json" },
  })
  await writeIndex(bucket, record)
  lookupCache.delete(record.keyHash)
  return record
}

export async function deleteToken(bucket: R2Bucket, id: string): Promise<void> {
  const loaded = await readRecord(bucket, tokenRecordKey(id))
  await bucket.delete(tokenRecordKey(id))
  if (loaded?.record.keyHash) {
    await bucket.delete(tokenIndexKey(loaded.record.keyHash))
    lookupCache.set(loaded.record.keyHash, null)
  }
}

/**
 * Record `lastUsedAt` at most hourly. The write is conditional on the etag the record was read at,
 * so a token revoked in the meantime is never resurrected.
 */
export async function touchLastUsed(
  bucket: R2Bucket,
  token: LoadedToken
): Promise<void> {
  const last = token.record.lastUsedAt
    ? Date.parse(token.record.lastUsedAt)
    : Number.NaN
  if (Number.isFinite(last) && Date.now() - last < LAST_USED_INTERVAL_MS) return
  const next: StoredToken = {
    ...token.record,
    lastUsedAt: new Date().toISOString(),
  }
  try {
    const written = await bucket.put(
      tokenRecordKey(next.id),
      JSON.stringify(next),
      {
        httpMetadata: { contentType: "application/json" },
        onlyIf: { etagMatches: token.etag },
      }
    )
    if (written)
      lookupCache.set(next.keyHash, { record: next, etag: written.etag })
    else lookupCache.delete(next.keyHash)
  } catch {
    // best effort
  }
}
