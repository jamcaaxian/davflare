/** Crypto and escaping helpers. Everything here is runtime-agnostic Web Crypto. */

const encoder = new TextEncoder()

export function toHex(bytes: Uint8Array): string {
  let out = ""
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0")
  return out
}

export async function sha256Hex(
  input: string | ArrayBuffer | ArrayBufferView
): Promise<string> {
  const data = typeof input === "string" ? encoder.encode(input) : input
  const digest = await crypto.subtle.digest("SHA-256", data as BufferSource)
  return toHex(new Uint8Array(digest))
}

/**
 * Constant-time string comparison that does not leak the length: both sides are hashed first,
 * then the fixed-size digests are compared with the runtime's timing-safe primitive.
 */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ])
  return timingSafeEqualBytes(new Uint8Array(da), new Uint8Array(db))
}

/** Constant-time comparison of equal-length byte arrays (false for different lengths). */
export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (
      x: ArrayBufferView | ArrayBuffer,
      y: ArrayBufferView | ArrayBuffer
    ) => boolean
  }
  if (typeof subtle.timingSafeEqual === "function")
    return subtle.timingSafeEqual(a, b)
  let diff = 0
  for (let i = 0; i < a.byteLength; i++) diff |= a[i]! ^ b[i]!
  return diff === 0
}

/** Constant-time comparison of two hex digests of the same algorithm. */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  return timingSafeEqualBytes(
    encoder.encode(a.toLowerCase()),
    encoder.encode(b.toLowerCase())
  )
}

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

export function randomHex(bytes = 16): string {
  return toHex(randomBytes(bytes))
}

/** URL-safe random token (base64url, no padding). 32 bytes ⇒ 256 bits. */
export function randomToken(bytes = 32): string {
  return base64UrlEncode(randomBytes(bytes))
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function base64UrlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/")
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** UTF-8 safe base64 (btoa only accepts Latin-1). */
export function utf8ToBase64(value: string): string {
  const bytes = encoder.encode(value)
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export function utf8FromBase64(value: string): string {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]!)
}

const LINE_SEPARATOR = String.fromCharCode(0x2028)
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029)

/** JSON that is safe to embed inside a `<script>` element. */
export function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replaceAll(LINE_SEPARATOR, "\\u2028")
    .replaceAll(PARAGRAPH_SEPARATOR, "\\u2029")
}
