/**
 * Slice: shares/collect/images. Implements `/api/collects` (GET/POST/PATCH/DELETE, owner or token
 * "api") and the anonymous upload surface `/collect/{token}` (page) + `/collect/{token}/{create,part,
 * complete,abort}` with its own `{ "error": "<code>" }` bodies.
 * Contract: legacy/functions/api/collects.ts, _collect*.ts, collect/[[token]].ts, docs/API.md;
 * add shared/api/collect.ts. Rate-limit with PUBLIC_LIMITER.
 */
import { placeholderRouter } from "./placeholder"

export const collectApiRoutes = placeholderRouter("/api/collects")
/** Mounted at `/collect` WITHOUT the authenticate middleware (public, token is the credential). */
export const collectPublicRoutes = placeholderRouter("/collect")
