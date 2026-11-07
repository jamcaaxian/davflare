/**
 * Slice: mcp/setup. Mounted at `/mcp` (gateMcp already enforced the `mcp` + `apiKey` flags).
 * JSON-RPC 2.0 over POST (batches, notifications 202, GET 405), protocol negotiation, the 25 legacy
 * tools with identical names/arguments, calling worker/services/* directly (no fake Requests).
 * Auth: token with scope "mcp", or the owner session (playground). Contract: legacy/functions/_mcp*.ts,
 * mcp.ts, docs/API.md; add shared/api/mcp.ts.
 */
import { placeholderRouter } from "../routes/placeholder"

export const mcpRoutes = placeholderRouter("/mcp")
