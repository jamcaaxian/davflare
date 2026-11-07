/**
 * Slice: mcp/setup. Implements `GET /api/setup` (owner only): post-deploy health check — R2
 * read/write/delete probe, WebDAV PROPFIND, flags, SITES_HOST sanity, MCP tools/list with a
 * temporary token. Contract: legacy/functions/api/_setup.ts + setup.ts, docs/deploy.md;
 * add shared/api/setup.ts.
 */
import { placeholderRouter } from "./placeholder"

export const setupRoutes = placeholderRouter("/api/setup")
