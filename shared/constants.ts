/**
 * On-bucket layout and platform limits shared by the Worker and the web app.
 * Every R2 key prefix the app reads or writes is listed here (docs/architecture.md §3.5).
 */

/** Root of all internal (non-user) keys. User data never lives under it. */
export const INTERNAL_ROOT = "_$flaredrive$"
export const INTERNAL_PREFIX = `${INTERNAL_ROOT}/`

/** R2 key prefixes / keys. Existing ones must never change (zero migration). */
export const R2_KEYS = {
  config: `${INTERNAL_PREFIX}config.json`,
  apiKeys: `${INTERNAL_PREFIX}apikeys/`,
  apiKeyIndex: `${INTERNAL_PREFIX}apikey-index/`,
  sessions: `${INTERNAL_PREFIX}sessions/`,
  passkeys: `${INTERNAL_PREFIX}passkeys/`,
  thumbnailsV1: `${INTERNAL_PREFIX}thumbnails/`,
  thumbnailRefsV1: `${INTERNAL_PREFIX}thumbnails/refs/`,
  thumbsV2: `${INTERNAL_PREFIX}thumbs/v2/`,
  photoIndex: `${INTERNAL_PREFIX}photo-index/`,
  trash: `${INTERNAL_PREFIX}trash/`,
  shares: `${INTERNAL_PREFIX}shares/`,
  images: `${INTERNAL_PREFIX}img/`,
  collects: `${INTERNAL_PREFIX}collects/`,
  collectStaging: `${INTERNAL_PREFIX}collect-staging/`,
  siteConfigs: `${INTERNAL_PREFIX}sites/`,
  siteHostnames: `${INTERNAL_PREFIX}site-hostnames/`,
  sitePublish: `${INTERNAL_PREFIX}site-publish/`,
  setupProbe: `${INTERNAL_PREFIX}setup-probe/`,
  usage: `${INTERNAL_PREFIX}stats/usage.json`,
} as const

/** User-visible prefixes with special meaning. */
export const SITES_PREFIX = "sites/"
export const AGENTS_PREFIX = "agents/"

/** Directory marker conventions (zero-byte object at the key without trailing slash). */
export const DIRECTORY_CONTENT_TYPE = "application/x-directory"
export const COLLECTION_RESOURCETYPE = "<collection />"

/** customMetadata keys on user objects. */
export const META = {
  resourcetype: "resourcetype",
  /** v1 thumbnail digest → `_$flaredrive$/thumbnails/{digest}.png` */
  thumbnail: "thumbnail",
  /** logical modification time, ms since epoch (string). Wins over `uploaded`. */
  mtime: "mtime",
  lockRecords: "lock_records",
  deadPropertyPrefix: "dead_property:",
  generated: "davflareGenerated",
} as const

/** Recursive operations (move/copy/delete/trash a tree) refuse larger trees per request. */
export const MAX_TREE_OBJECTS = 3000
/** `/api/list?limit=` upper bound (legacy). */
export const LIST_PAGE_MAX = 1000
/** Request bodies must stay below this (Cloudflare zone limit). */
export const SINGLE_UPLOAD_MAX_BYTES = 100 * 1024 * 1024
/** R2: every part but the last must be at least 5 MiB; at most 10,000 parts. */
export const MULTIPART_MIN_PART_BYTES = 5 * 1024 * 1024
export const MULTIPART_MAX_PARTS = 10_000
/** Part size the web client uses for multipart uploads. */
export const WEB_UPLOAD_PART_BYTES = 50 * 1024 * 1024
/** Files at or above this size use multipart from the web client. */
export const WEB_MULTIPART_THRESHOLD = 50 * 1024 * 1024

/** v2 thumbnail sizes (long edge, px). */
export const THUMB_SIZES = { grid: 480, view: 1920 } as const
export const THUMB_MAX_BYTES = 2 * 1024 * 1024

/** Request header carrying a file's original modification time (ms since epoch). */
export const MTIME_HEADER = "X-File-Mtime"

/** Session cookie names: `__Host-` requires HTTPS; plain HTTP (local dev) uses the bare name. */
export const SESSION_COOKIE_SECURE = "__Host-df_session"
export const SESSION_COOKIE_INSECURE = "df_session"
/** Share extract-code cookie (legacy, Path=/share/{token}). */
export const SHARE_CODE_COOKIE = "fd_share_code"
