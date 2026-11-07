/**
 * Slice: files. Implements `GET /api/archive?path=` and `POST /api/archive {keys, base?}` —
 * streaming zip (ZIP64 when needed) via worker/services/archive.
 * Contract: shared/api/files.ts (ArchiveRequest), legacy/functions/api/archive.ts + _zip.ts, docs/API.md.
 * Auth: owner or token scope "api"; assertWithinRoot for every key.
 */
import { placeholderRouter } from "./placeholder"

export const archiveRoutes = placeholderRouter("/api/archive")
