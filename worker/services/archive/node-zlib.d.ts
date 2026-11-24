// workerd implements `node:zlib` natively under the `nodejs_compat` flag (wrangler.jsonc).
// Only the piece the archive writer uses is declared here (no @types/node in the worker project).
declare module "node:zlib" {
  /** CRC-32 of `data`, continuing from `value` (default 0). */
  export function crc32(data: Uint8Array | string, value?: number): number
}
