/**
 * Slice: files. Implements `/api/upload` — single upload (multipart field `file` or raw body +
 * `X-File-Name`, `overwrite=1`, unique `name (2).ext`), and multipart create/part/complete/abort.
 * One implementation in worker/services/uploads shared with WebDAV `?uploads` and MCP.
 * Contract: shared/api/uploads.ts, legacy/functions/api/upload.ts, docs/API.md.
 * Auth: requireScope(principal, "api") + requireWritable + assertWithinRoot. Honour `X-File-Mtime`.
 */
import { placeholderRouter } from "./placeholder"

export const uploadRoutes = placeholderRouter("/api/upload")
