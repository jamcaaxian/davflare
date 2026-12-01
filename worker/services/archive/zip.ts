/**
 * Streaming ZIP writer.
 *
 * - Store method (no compression): photos and videos are already compressed, and the output size
 *   is known before the first byte, so responses can carry an exact Content-Length.
 * - Bodies stream through one chunk at a time; CRC-32 is computed on the fly and written in a data
 *   descriptor after each file (general purpose bit 3).
 * - UTF-8 names (bit 11), Unix "version made by" with Unix modes (legacy #119), Info-ZIP extended
 *   timestamp 0x5455 with the UTC mtime (legacy #121), DOS time in UTC as the fallback.
 * - ZIP64 wherever a value needs it: entries ≥ 4 GiB, offsets ≥ 4 GiB, ≥ 65535 entries or a central
 *   directory past 4 GiB (legacy fflate output had no ZIP64 at all).
 *
 * References: PKWARE APPNOTE.TXT 6.3.10 — 4.3.7 local file header, 4.3.9 data descriptor,
 * 4.3.12 central directory header, 4.3.14 / 4.3.15 zip64 end of central directory record / locator,
 * 4.3.16 end of central directory, 4.5.3 zip64 extended information extra field;
 * Info-ZIP extrafld.txt for 0x5455.
 */
import { crc32 } from "./crc32"

export interface ZipEntry {
  /** Path inside the archive; directories end with "/". */
  name: string
  /** Exact byte length of the body (ignored for directories). */
  size: number
  mtime: Date
  /** Produces the body when the writer reaches this entry. Not called for directories or empty files. */
  open?: () => Promise<ReadableStream<Uint8Array>>
}

export interface ZipOptions {
  /** Write ZIP64 records even when nothing needs them (tests and readers that want to exercise them). */
  forceZip64?: boolean
}

export interface PlannedEntry {
  entry: ZipEntry
  nameBytes: Uint8Array
  isDir: boolean
  size: number
  /** Sizes are written as 8-byte ZIP64 values (local extra, data descriptor, central extra). */
  zip64: boolean
  /** Byte offset of the local file header. */
  offset: number
}

export interface ZipLayout {
  entries: PlannedEntry[]
  centralOffset: number
  centralSize: number
  /** A ZIP64 end of central directory record + locator precede the classic one. */
  zip64End: boolean
  totalSize: number
  force: boolean
}

const SIG_LOCAL = 0x04034b50
const SIG_DESCRIPTOR = 0x08074b50
const SIG_CENTRAL = 0x02014b50
const SIG_ZIP64_END = 0x06064b50
const SIG_ZIP64_LOCATOR = 0x07064b50
const SIG_END = 0x06054b50

export const U16_MAX = 0xffff
export const U32_MAX = 0xffffffff

const FLAG_DATA_DESCRIPTOR = 0x0008
const FLAG_UTF8 = 0x0800
const VERSION_DEFAULT = 20
const VERSION_ZIP64 = 45
/** Host 3 = Unix (APPNOTE 4.4.2.2), spec version 4.5. */
const VERSION_MADE_BY = (3 << 8) | VERSION_ZIP64
/** Unix mode in the high 16 bits; directories also carry the MS-DOS directory bit. */
export const ZIP_FILE_ATTRS = (0o100644 << 16) >>> 0
export const ZIP_DIR_ATTRS = ((0o040755 << 16) | 0x10) >>> 0

const EXTRA_ZIP64 = 0x0001
export const EXTRA_EXTENDED_TIMESTAMP = 0x5455
/** Header (4) + flags (1) + mtime (4). Identical in local and central headers when only mtime is set. */
const TIMESTAMP_EXTRA_SIZE = 9

const LOCAL_FIXED = 30
const CENTRAL_FIXED = 46
const ZIP64_END_SIZE = 56
const ZIP64_LOCATOR_SIZE = 20
const END_SIZE = 22

const encoder = new TextEncoder()

class ByteWriter {
  readonly bytes: Uint8Array
  private readonly view: DataView
  private position = 0

  constructor(size: number) {
    this.bytes = new Uint8Array(size)
    this.view = new DataView(this.bytes.buffer)
  }

  u8(value: number): this {
    this.view.setUint8(this.position, value)
    this.position += 1
    return this
  }

  u16(value: number): this {
    this.view.setUint16(this.position, value, true)
    this.position += 2
    return this
  }

  u32(value: number): this {
    this.view.setUint32(this.position, value >>> 0, true)
    this.position += 4
    return this
  }

  u64(value: number): this {
    this.view.setBigUint64(this.position, BigInt(value), true)
    this.position += 8
    return this
  }

  raw(bytes: Uint8Array): this {
    this.bytes.set(bytes, this.position)
    this.position += bytes.length
    return this
  }

  done(): Uint8Array {
    if (this.position !== this.bytes.length) {
      throw new Error(
        `zip header size mismatch: wrote ${this.position} of ${this.bytes.length}`
      )
    }
    return this.bytes
  }
}

/**
 * MS-DOS date/time (local time by spec; Workers run in UTC, so these are UTC — the 0x5455 field
 * carries the exact instant). Out-of-range instants clamp to the DOS range 1980–2107.
 */
export function dosDateTime(date: Date): { time: number; date: number } {
  let value = date
  if (Number.isNaN(value.getTime()) || value.getUTCFullYear() < 1980)
    value = new Date(Date.UTC(1980, 0, 1))
  else if (value.getUTCFullYear() > 2107)
    value = new Date(Date.UTC(2107, 11, 31, 23, 59, 58))
  return {
    time:
      (value.getUTCHours() << 11) |
      (value.getUTCMinutes() << 5) |
      Math.floor(value.getUTCSeconds() / 2),
    date:
      ((value.getUTCFullYear() - 1980) << 9) |
      ((value.getUTCMonth() + 1) << 5) |
      value.getUTCDate(),
  }
}

/** Unix seconds for the 0x5455 field, clamped to its unsigned 32-bit range. */
export function unixSeconds(date: Date): number {
  const seconds = Math.floor(date.getTime() / 1000)
  if (!Number.isFinite(seconds) || seconds < 0) return 0
  return Math.min(seconds, U32_MAX)
}

function writeTimestampExtra(writer: ByteWriter, mtime: Date): void {
  writer.u16(EXTRA_EXTENDED_TIMESTAMP).u16(5).u8(0x01).u32(unixSeconds(mtime))
}

function localExtraSize(entry: PlannedEntry): number {
  return (entry.zip64 ? 4 + 16 : 0) + TIMESTAMP_EXTRA_SIZE
}

function centralZip64Fields(
  entry: PlannedEntry,
  force: boolean
): { sizes: boolean; offset: boolean } {
  return { sizes: entry.zip64, offset: force || entry.offset >= U32_MAX }
}

function centralExtraSize(entry: PlannedEntry, force: boolean): number {
  const fields = centralZip64Fields(entry, force)
  const zip64Length = (fields.sizes ? 16 : 0) + (fields.offset ? 8 : 0)
  return (zip64Length ? 4 + zip64Length : 0) + TIMESTAMP_EXTRA_SIZE
}

function localHeaderSize(entry: PlannedEntry): number {
  return LOCAL_FIXED + entry.nameBytes.length + localExtraSize(entry)
}

function descriptorSize(entry: PlannedEntry): number {
  if (entry.isDir) return 0
  return entry.zip64 ? 24 : 16
}

function centralHeaderSize(entry: PlannedEntry, force: boolean): number {
  return CENTRAL_FIXED + entry.nameBytes.length + centralExtraSize(entry, force)
}

/** Decide every offset and size up front; `totalSize` is the exact length of `zipStream`'s output. */
export function zipLayout(
  entries: readonly ZipEntry[],
  options: ZipOptions = {}
): ZipLayout {
  const force = options.forceZip64 === true
  let offset = 0
  const planned: PlannedEntry[] = []
  for (const entry of entries) {
    const isDir = entry.name.endsWith("/")
    const nameBytes = encoder.encode(entry.name)
    if (nameBytes.length === 0 || nameBytes.length > U16_MAX)
      throw new Error(`invalid zip entry name "${entry.name}"`)
    const size = isDir ? 0 : entry.size
    if (!Number.isSafeInteger(size) || size < 0)
      throw new Error(`invalid size for zip entry "${entry.name}"`)
    const plannedEntry: PlannedEntry = {
      entry,
      nameBytes,
      isDir,
      size,
      zip64: !isDir && (force || size >= U32_MAX),
      offset,
    }
    planned.push(plannedEntry)
    offset +=
      localHeaderSize(plannedEntry) + size + descriptorSize(plannedEntry)
  }
  const centralOffset = offset
  let centralSize = 0
  for (const entry of planned) centralSize += centralHeaderSize(entry, force)
  const zip64End =
    force ||
    planned.length >= U16_MAX ||
    centralOffset >= U32_MAX ||
    centralSize >= U32_MAX
  const totalSize =
    centralOffset +
    centralSize +
    (zip64End ? ZIP64_END_SIZE + ZIP64_LOCATOR_SIZE : 0) +
    END_SIZE
  return {
    entries: planned,
    centralOffset,
    centralSize,
    zip64End,
    totalSize,
    force,
  }
}

export function localHeader(entry: PlannedEntry): Uint8Array {
  const { time, date } = dosDateTime(entry.entry.mtime)
  const writer = new ByteWriter(localHeaderSize(entry))
  writer
    .u32(SIG_LOCAL)
    .u16(entry.zip64 ? VERSION_ZIP64 : VERSION_DEFAULT)
    .u16(entry.isDir ? FLAG_UTF8 : FLAG_UTF8 | FLAG_DATA_DESCRIPTOR)
    .u16(0) // stored
    .u16(time)
    .u16(date)
    .u32(0) // CRC-32: in the data descriptor (directories: CRC of nothing is 0)
    .u32(entry.zip64 ? U32_MAX : 0) // compressed size: in the data descriptor
    .u32(entry.zip64 ? U32_MAX : 0) // uncompressed size: in the data descriptor
    .u16(entry.nameBytes.length)
    .u16(localExtraSize(entry))
    .raw(entry.nameBytes)
  // With bit 3 set the local ZIP64 sizes are zero; the descriptor carries the real values (4.4.4).
  if (entry.zip64) writer.u16(EXTRA_ZIP64).u16(16).u64(0).u64(0)
  writeTimestampExtra(writer, entry.entry.mtime)
  return writer.done()
}

export function dataDescriptor(
  crc: number,
  size: number,
  zip64: boolean
): Uint8Array {
  const writer = new ByteWriter(zip64 ? 24 : 16)
  writer.u32(SIG_DESCRIPTOR).u32(crc)
  if (zip64) writer.u64(size).u64(size)
  else writer.u32(size).u32(size)
  return writer.done()
}

export function centralHeader(
  entry: PlannedEntry,
  crc: number,
  force: boolean
): Uint8Array {
  const { time, date } = dosDateTime(entry.entry.mtime)
  const fields = centralZip64Fields(entry, force)
  const zip64Length = (fields.sizes ? 16 : 0) + (fields.offset ? 8 : 0)
  const writer = new ByteWriter(centralHeaderSize(entry, force))
  writer
    .u32(SIG_CENTRAL)
    .u16(VERSION_MADE_BY)
    .u16(fields.sizes || fields.offset ? VERSION_ZIP64 : VERSION_DEFAULT)
    .u16(entry.isDir ? FLAG_UTF8 : FLAG_UTF8 | FLAG_DATA_DESCRIPTOR)
    .u16(0)
    .u16(time)
    .u16(date)
    .u32(crc)
    .u32(fields.sizes ? U32_MAX : entry.size)
    .u32(fields.sizes ? U32_MAX : entry.size)
    .u16(entry.nameBytes.length)
    .u16(centralExtraSize(entry, force))
    .u16(0) // comment length
    .u16(0) // disk number start
    .u16(0) // internal attributes
    .u32(entry.isDir ? ZIP_DIR_ATTRS : ZIP_FILE_ATTRS)
    .u32(fields.offset ? U32_MAX : entry.offset)
    .raw(entry.nameBytes)
  if (zip64Length) {
    // Only the fields whose header value is 0xFFFFFFFF, in this order (4.5.3).
    writer.u16(EXTRA_ZIP64).u16(zip64Length)
    if (fields.sizes) writer.u64(entry.size).u64(entry.size)
    if (fields.offset) writer.u64(entry.offset)
  }
  writeTimestampExtra(writer, entry.entry.mtime)
  return writer.done()
}

export function endRecords(
  layout: Pick<
    ZipLayout,
    "centralOffset" | "centralSize" | "zip64End" | "force"
  > & { count: number }
): Uint8Array {
  const { count, centralOffset, centralSize, zip64End, force } = layout
  const writer = new ByteWriter(
    (zip64End ? ZIP64_END_SIZE + ZIP64_LOCATOR_SIZE : 0) + END_SIZE
  )
  if (zip64End) {
    writer
      .u32(SIG_ZIP64_END)
      .u64(ZIP64_END_SIZE - 12) // size of the remaining record
      .u16(VERSION_MADE_BY)
      .u16(VERSION_ZIP64)
      .u32(0) // this disk
      .u32(0) // disk with the central directory
      .u64(count)
      .u64(count)
      .u64(centralSize)
      .u64(centralOffset)
      .u32(SIG_ZIP64_LOCATOR)
      .u32(0) // disk with the zip64 end record
      .u64(centralOffset + centralSize)
      .u32(1) // total disks
  }
  const overflowCount = force || count >= U16_MAX
  const overflowSize = force || centralSize >= U32_MAX
  const overflowOffset = force || centralOffset >= U32_MAX
  writer
    .u32(SIG_END)
    .u16(0)
    .u16(0)
    .u16(overflowCount ? U16_MAX : count)
    .u16(overflowCount ? U16_MAX : count)
    .u32(overflowSize ? U32_MAX : centralSize)
    .u32(overflowOffset ? U32_MAX : centralOffset)
    .u16(0) // comment length
  return writer.done()
}

async function* generate(layout: ZipLayout): AsyncGenerator<Uint8Array> {
  const crcs: number[] = []
  const entries = layout.entries
  const open = (
    entry: PlannedEntry | undefined
  ): Promise<ReadableStream<Uint8Array>> | null => {
    if (!entry || entry.isDir || entry.size === 0) return null
    const promise = entry.entry.open
      ? entry.entry.open()
      : Promise.reject(new Error(`no body for "${entry.entry.name}"`))
    // Opened ahead of time: a rejection is handled when the entry is reached (or in `finally`).
    promise.catch(() => undefined)
    return promise
  }
  // Open the next body while the current one streams so per-object latency overlaps.
  let pending: Promise<ReadableStream<Uint8Array>> | null = open(entries[0])
  try {
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index]!
      const current = pending
      pending = null
      yield localHeader(entry)
      if (entry.isDir) {
        crcs.push(0)
        pending = open(entries[index + 1])
        continue
      }
      let crc = 0
      let written = 0
      if (current) {
        const reader = (await current).getReader()
        pending = open(entries[index + 1])
        let finished = false
        try {
          for (;;) {
            const { value, done } = await reader.read()
            if (done) break
            if (!value || value.byteLength === 0) continue
            written += value.byteLength
            if (written > entry.size)
              throw new Error(`"${entry.entry.name}" is larger than planned`)
            crc = crc32(value, crc)
            yield value
          }
          finished = true
        } finally {
          if (finished) reader.releaseLock()
          else await reader.cancel().catch(() => undefined)
        }
      } else {
        pending = open(entries[index + 1])
      }
      if (written !== entry.size)
        throw new Error(`"${entry.entry.name}" changed size while zipping`)
      crcs.push(crc)
      yield dataDescriptor(crc, entry.size, entry.zip64)
    }
    for (let index = 0; index < entries.length; index++) {
      yield centralHeader(entries[index]!, crcs[index]!, layout.force)
    }
    yield endRecords({ ...layout, count: entries.length })
  } finally {
    // Cancelled or failed: release a body that was opened ahead of time.
    if (pending) {
      const stream = await (
        pending as Promise<ReadableStream<Uint8Array>>
      ).catch(() => null)
      await stream?.cancel().catch(() => undefined)
    }
  }
}

/** Stream the archive described by `layout` (exactly `layout.totalSize` bytes). */
export function zipStream(layout: ZipLayout): ReadableStream<Uint8Array> {
  const iterator = generate(layout)
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const { value, done } = await iterator.next()
          if (done) controller.close()
          else controller.enqueue(value)
        } catch (error) {
          controller.error(error)
        }
      },
      async cancel() {
        await iterator.return(undefined)
      },
    },
    { highWaterMark: 0 }
  )
}
