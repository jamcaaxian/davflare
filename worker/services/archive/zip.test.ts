import { unzipSync } from "fflate"
import { describe, expect, it } from "vitest"
import { crc32, crc32Js } from "./crc32"
import {
  centralHeader,
  dosDateTime,
  endRecords,
  EXTRA_EXTENDED_TIMESTAMP,
  U32_MAX,
  ZIP_DIR_ATTRS,
  ZIP_FILE_ATTRS,
  zipLayout,
  zipStream,
  type ZipEntry,
} from "./zip"

const MTIME = new Date("2024-05-06T07:08:10Z")
const encoder = new TextEncoder()

function file(
  name: string,
  content: string | Uint8Array,
  mtime = MTIME
): ZipEntry {
  const data = typeof content === "string" ? encoder.encode(content) : content
  return {
    name,
    size: data.byteLength,
    mtime,
    open: async () => new Response(data).body!,
  }
}

async function collect(
  stream: ReadableStream<Uint8Array>
): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Central directory headers: [name, made-by host, flags, external attrs, extra fields]. */
function centralEntries(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const results: Array<{
    name: string
    host: number
    flags: number
    attrs: number
    extras: Map<number, DataView>
  }> = []
  for (let offset = 0; offset + 46 <= data.length; offset++) {
    if (view.getUint32(offset, true) !== 0x02014b50) continue
    const nameLength = view.getUint16(offset + 28, true)
    const extraLength = view.getUint16(offset + 30, true)
    const name = new TextDecoder().decode(
      data.subarray(offset + 46, offset + 46 + nameLength)
    )
    const extras = new Map<number, DataView>()
    let cursor = offset + 46 + nameLength
    const end = cursor + extraLength
    while (cursor + 4 <= end) {
      const id = view.getUint16(cursor, true)
      const size = view.getUint16(cursor + 2, true)
      extras.set(
        id,
        new DataView(data.buffer, data.byteOffset + cursor + 4, size)
      )
      cursor += 4 + size
    }
    results.push({
      name,
      host: view.getUint8(offset + 5),
      flags: view.getUint16(offset + 8, true),
      attrs: view.getUint32(offset + 38, true),
      extras,
    })
  }
  return results
}

describe("crc32", () => {
  it("matches the reference value incrementally, natively and in JS", () => {
    expect(crc32(encoder.encode("hello"))).toBe(0x3610a686)
    expect(crc32Js(encoder.encode("hello"))).toBe(0x3610a686)
    expect(crc32(encoder.encode("lo"), crc32(encoder.encode("hel")))).toBe(
      0x3610a686
    )
    expect(crc32Js(encoder.encode("lo"), crc32Js(encoder.encode("hel")))).toBe(
      0x3610a686
    )
  })
})

describe("zip writer", () => {
  const entries = (): ZipEntry[] => [
    { name: "empty/", size: 0, mtime: MTIME },
    file("a.txt", "hello"),
    file("目录/照片.jpg", new Uint8Array(70_000).fill(7)),
    file("zero.bin", ""),
  ]

  it("streams an archive that readers open, of exactly the planned size", async () => {
    const layout = zipLayout(entries())
    const data = await collect(zipStream(layout))
    expect(data.byteLength).toBe(layout.totalSize)
    const files = unzipSync(data)
    expect(Object.keys(files).sort()).toEqual([
      "a.txt",
      "empty/",
      "zero.bin",
      "目录/照片.jpg",
    ])
    expect(new TextDecoder().decode(files["a.txt"])).toBe("hello")
    expect(files["目录/照片.jpg"]!.byteLength).toBe(70_000)
    expect(files["zero.bin"]!.byteLength).toBe(0)
  })

  it("marks entries Unix-made with UTF-8 names, Unix modes and the 0x5455 timestamp", async () => {
    const data = await collect(zipStream(zipLayout(entries())))
    const central = centralEntries(data)
    expect(central.map((entry) => entry.name)).toEqual([
      "empty/",
      "a.txt",
      "目录/照片.jpg",
      "zero.bin",
    ])
    for (const entry of central) {
      expect(entry.host).toBe(3)
      expect(entry.flags & 0x0800).toBe(0x0800)
      expect(entry.attrs).toBe(
        entry.name.endsWith("/") ? ZIP_DIR_ATTRS : ZIP_FILE_ATTRS
      )
      const stamp = entry.extras.get(EXTRA_EXTENDED_TIMESTAMP)!
      expect(stamp.getUint8(0)).toBe(1)
      expect(stamp.getUint32(1, true)).toBe(MTIME.getTime() / 1000)
    }
  })

  it("writes ZIP64 records readers accept when forced", async () => {
    const layout = zipLayout(entries(), { forceZip64: true })
    const data = await collect(zipStream(layout))
    expect(data.byteLength).toBe(layout.totalSize)
    const view = new DataView(data.buffer)
    const eocd = data.byteLength - 22
    expect(view.getUint32(eocd, true)).toBe(0x06054b50)
    expect(view.getUint32(eocd + 16, true)).toBe(U32_MAX) // offset lives in the ZIP64 record
    expect(view.getUint32(eocd - 20, true)).toBe(0x07064b50) // locator
    const files = unzipSync(data)
    expect(new TextDecoder().decode(files["a.txt"])).toBe("hello")
    expect(files["目录/照片.jpg"]!.byteLength).toBe(70_000)
  })

  it("plans ZIP64 sizes and offsets beyond 4 GiB", () => {
    const big: ZipEntry = {
      name: "movie.mov",
      size: 5 * 1024 ** 3,
      mtime: MTIME,
    }
    const after: ZipEntry = { name: "after.txt", size: 10, mtime: MTIME }
    const layout = zipLayout([big, after])
    const [first, second] = layout.entries
    expect(first!.zip64).toBe(true)
    expect(second!.zip64).toBe(false)
    expect(second!.offset).toBeGreaterThan(U32_MAX)
    expect(layout.zip64End).toBe(true)

    const bigHeader = new DataView(centralHeader(first!, 0, false).buffer)
    expect(bigHeader.getUint32(20, true)).toBe(U32_MAX)
    expect(bigHeader.getUint32(24, true)).toBe(U32_MAX)
    const bigExtra = 46 + "movie.mov".length
    expect(bigHeader.getUint16(bigExtra, true)).toBe(1)
    expect(bigHeader.getUint16(bigExtra + 2, true)).toBe(16)
    expect(bigHeader.getBigUint64(bigExtra + 4, true)).toBe(BigInt(big.size))

    const afterHeader = new DataView(centralHeader(second!, 0, false).buffer)
    expect(afterHeader.getUint32(42, true)).toBe(U32_MAX)
    const afterExtra = 46 + "after.txt".length
    expect(afterHeader.getUint16(afterExtra + 2, true)).toBe(8)
    expect(afterHeader.getBigUint64(afterExtra + 4, true)).toBe(
      BigInt(second!.offset)
    )

    const end = new DataView(endRecords({ ...layout, count: 2 }).buffer)
    expect(end.getUint32(0, true)).toBe(0x06064b50)
    expect(end.getBigUint64(48, true)).toBe(BigInt(layout.centralOffset))
    expect(end.getUint32(56, true)).toBe(0x07064b50)
    expect(end.getUint32(76, true)).toBe(0x06054b50)
  })

  it("needs the ZIP64 end record from 65535 entries on", () => {
    const many = Array.from({ length: 65_535 }, (_, index) => ({
      name: `d${index}/`,
      size: 0,
      mtime: MTIME,
    }))
    expect(zipLayout(many).zip64End).toBe(true)
    expect(zipLayout(many.slice(1)).zip64End).toBe(false)
  })

  it("aborts instead of corrupting the archive when a body differs from the plan", async () => {
    const liar: ZipEntry = {
      name: "x.bin",
      size: 10,
      mtime: MTIME,
      open: async () => new Response("short").body!,
    }
    await expect(collect(zipStream(zipLayout([liar])))).rejects.toThrow(
      /changed size/
    )
  })

  it("clamps DOS dates to 1980–2107", () => {
    expect(dosDateTime(new Date("1970-01-01T00:00:00Z")).date).toBe(
      (0 << 9) | (1 << 5) | 1
    )
    expect(dosDateTime(new Date("2200-01-01T00:00:00Z")).date >> 9).toBe(127)
  })
})
