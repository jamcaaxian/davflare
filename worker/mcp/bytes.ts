/**
 * Content encoding for tool arguments and results (legacy legacy/functions/_mcpBytes.ts).
 * Base64 decoding writes straight into a Uint8Array (no intermediate binary string), so a 25 MB
 * upload costs its bytes once rather than twice.
 */
import type { McpContentEncoding } from "@shared/api/mcp"

const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
const LOOKUP = new Int8Array(128).fill(-1)
for (let index = 0; index < ALPHABET.length; index++)
  LOOKUP[ALPHABET.charCodeAt(index)] = index
// URL-safe input is accepted too.
LOOKUP["-".charCodeAt(0)] = 62
LOOKUP["_".charCodeAt(0)] = 63

const WHITESPACE = new Set([9, 10, 12, 13, 32])

/** Forgiving base64 (whitespace ignored, padding optional). Throws on anything else. */
export function decodeBase64(value: string): Uint8Array {
  const out = new Uint8Array(Math.floor((value.length * 3) / 4) + 3)
  let buffer = 0
  let bits = 0
  let length = 0
  let symbols = 0
  let padding = 0
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (WHITESPACE.has(code)) continue
    if (code === 61) {
      padding++
      continue
    }
    const sextet = code < 128 ? LOOKUP[code]! : -1
    if (sextet < 0 || padding > 0) throw new Error("Invalid base64 content")
    buffer = ((buffer << 6) | sextet) & 0xffffff
    bits += 6
    symbols++
    if (bits >= 8) {
      bits -= 8
      out[length++] = (buffer >> bits) & 0xff
    }
  }
  if (
    symbols % 4 === 1 ||
    padding > 2 ||
    (padding > 0 && (symbols + padding) % 4 !== 0)
  ) {
    throw new Error("Invalid base64 content")
  }
  return out.subarray(0, length)
}

export function encodeBase64(bytes: Uint8Array): string {
  let binary = ""
  const chunk = 0x2000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

/** `utf8` (default) or `base64` tool content → bytes, with the legacy error texts. */
export function decodeContent(
  content: string,
  encoding: string | undefined,
  fallback: McpContentEncoding = "utf8"
): { ok: true; bytes: Uint8Array } | { ok: false; error: string } {
  const name = (encoding || fallback).trim().toLowerCase()
  if (name === "utf8" || name === "utf-8")
    return { ok: true, bytes: new TextEncoder().encode(content) }
  if (name === "base64") {
    try {
      return { ok: true, bytes: decodeBase64(content) }
    } catch {
      return { ok: false, error: "Invalid base64 content" }
    }
  }
  return { ok: false, error: "encoding must be utf8 or base64" }
}

/** Valid UTF-8 without NUL bytes is returned as text; anything else as base64. */
export function isUtf8Text(bytes: Uint8Array): boolean {
  try {
    return !new TextDecoder("utf-8", { fatal: true, ignoreBOM: false })
      .decode(bytes)
      .includes("\0")
  } catch {
    return false
  }
}

/** Read `length` bytes starting at `offset` from a stream, then cancel the rest. */
export async function readStreamSlice(
  stream: ReadableStream<Uint8Array>,
  offset: number,
  length: number
): Promise<Uint8Array> {
  const out = new Uint8Array(length)
  let position = 0
  let filled = 0
  const reader = stream.getReader()
  try {
    while (filled < length) {
      const { value, done } = await reader.read()
      if (done) break
      const end = position + value.byteLength
      if (end > offset) {
        const from = Math.max(offset - position, 0)
        const take = Math.min(value.byteLength - from, length - filled)
        out.set(value.subarray(from, from + take), filled)
        filled += take
      }
      position = end
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  return out.subarray(0, filled)
}
