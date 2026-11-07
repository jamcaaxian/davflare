/**
 * API contract: request/response DTOs shared by the Worker and the web app.
 * Each domain file documents its endpoints. Legacy endpoints keep their wire format exactly
 * (docs/API.md); v2 additions are optional fields or new endpoints.
 */
export * from "./errors"
export * from "./auth"
export * from "./config"
export * from "./tokens"
export * from "./files"
export * from "./uploads"
export * from "./thumbs"
export * from "./photos"
export * from "./usage"

// Domains added by their slices (one file each, re-exported here):
//   trash.ts     — GET/POST/DELETE /api/trash, restore                  (slice: files/trash)
//   shares.ts    — /api/shares + /share/{token} landing                 (slice: shares/collect/images)
//   collect.ts   — /api/collects + /collect/{token}/*                   (slice: shares/collect/images)
//   images.ts    — /api/images + SITES_HOST/i/{id}                      (slice: shares/collect/images)
//   sites.ts     — /api/sites + publishing + SITES_HOST serving         (slice: sites)
//   setup.ts     — GET /api/setup                                       (slice: mcp/setup)
//   mcp.ts       — POST /mcp tool names/arguments                       (slice: mcp/setup)
//   passkeys.ts  — /api/auth/passkeys/*                                 (slice: auth/passkeys)
