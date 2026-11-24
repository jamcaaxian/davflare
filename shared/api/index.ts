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
export * from "./trash"
export * from "./sites"
export * from "./shares"
export * from "./collect"
export * from "./images"

// Domains added by their slices (one file each, re-exported here):
//   setup.ts     — GET /api/setup                                       (slice: mcp/setup)
//   mcp.ts       — POST /mcp tool names/arguments                       (slice: mcp/setup)
//   passkeys.ts  — /api/auth/passkeys/*                                 (slice: auth/passkeys)
