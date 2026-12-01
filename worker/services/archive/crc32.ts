/**
 * CRC-32 (IEEE 802.3) with incremental updates. Uses workerd's native `node:zlib` implementation
 * (`nodejs_compat`); the table-driven fallback keeps the archive writer working without it.
 */
import * as zlib from "node:zlib"

type Crc32 = (data: Uint8Array, value?: number) => number

const native: Crc32 | undefined =
  typeof zlib.crc32 === "function" ? zlib.crc32 : undefined

let table: Uint32Array | undefined

function buildTable(): Uint32Array {
  const result = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    result[n] = c >>> 0
  }
  return result
}

export function crc32Js(data: Uint8Array, value = 0): number {
  table ??= buildTable()
  let crc = ~value >>> 0
  for (let i = 0; i < data.length; i++)
    crc = table[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)
  return ~crc >>> 0
}

/** CRC-32 of `data`, continuing from `value` (the CRC of everything before it). */
export function crc32(data: Uint8Array, value = 0): number {
  return (native ? native(data, value) : crc32Js(data, value)) >>> 0
}
