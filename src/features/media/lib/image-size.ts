/**
 * Pixel size from the first bytes of an image file, without decoding it (decoding a 48 MP photo
 * just to learn its aspect ratio would cost ~190 MB). Covers JPEG, PNG, GIF, WebP, BMP and the
 * ISO-BMFF family (HEIC/HEIF/AVIF, via the `ispe` property box).
 */
export interface PixelSize {
  width: number
  height: number
}

/** How many leading bytes `imageSize` wants (JPEG SOF can sit after a large EXIF block). */
export const IMAGE_HEADER_BYTES = 256 * 1024

function u16be(b: Uint8Array, i: number) {
  return (b[i]! << 8) | b[i + 1]!
}
function u16le(b: Uint8Array, i: number) {
  return b[i]! | (b[i + 1]! << 8)
}
function u24le(b: Uint8Array, i: number) {
  return b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16)
}
function u32be(b: Uint8Array, i: number) {
  return (
    ((b[i]! << 24) >>> 0) + ((b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!)
  )
}
function i32le(b: Uint8Array, i: number) {
  return b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16) | (b[i + 3]! << 24)
}
function ascii(b: Uint8Array, i: number, length: number) {
  return String.fromCharCode(...b.subarray(i, i + length))
}

function valid(size: PixelSize | null): PixelSize | null {
  return size && size.width > 0 && size.height > 0 ? size : null
}

function jpeg(b: Uint8Array): PixelSize | null {
  let i = 2
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++
      continue
    }
    const marker = b[i + 1]!
    if (marker === 0xff) {
      i++
      continue
    }
    // Standalone markers carry no length.
    if (
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      i += 2
      continue
    }
    const length = u16be(b, i + 2)
    const isSof =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    if (isSof) return valid({ height: u16be(b, i + 5), width: u16be(b, i + 7) })
    if (marker === 0xd9 || marker === 0xda) return null
    i += 2 + length
  }
  return null
}

function webp(b: Uint8Array): PixelSize | null {
  const chunk = ascii(b, 12, 4)
  if (chunk === "VP8 ")
    return valid({
      width: u16le(b, 26) & 0x3fff,
      height: u16le(b, 28) & 0x3fff,
    })
  if (chunk === "VP8L") {
    const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24)
    return valid({
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    })
  }
  if (chunk === "VP8X")
    return valid({ width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 })
  return null
}

/** ISO-BMFF: find the first `ispe` (image spatial extents) box. */
function isobmff(b: Uint8Array): PixelSize | null {
  for (let i = 4; i + 16 < b.length; i++) {
    if (
      b[i] === 0x69 &&
      b[i + 1] === 0x73 &&
      b[i + 2] === 0x70 &&
      b[i + 3] === 0x65
    ) {
      // box: size(4) 'ispe'(4) version/flags(4) width(4) height(4)
      return valid({ width: u32be(b, i + 8), height: u32be(b, i + 12) })
    }
  }
  return null
}

export function imageSize(bytes: Uint8Array): PixelSize | null {
  if (bytes.length < 24) return null
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpeg(bytes)
  if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === "PNG")
    return valid({ width: u32be(bytes, 16), height: u32be(bytes, 20) })
  if (ascii(bytes, 0, 4) === "GIF8")
    return valid({ width: u16le(bytes, 6), height: u16le(bytes, 8) })
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP")
    return webp(bytes)
  if (bytes[0] === 0x42 && bytes[1] === 0x4d)
    return valid({
      width: i32le(bytes, 18),
      height: Math.abs(i32le(bytes, 22)),
    })
  if (ascii(bytes, 4, 4) === "ftyp") return isobmff(bytes)
  return null
}

/** EXIF orientations 5–8 rotate by 90°, so the displayed width and height swap. */
export function orientedSize(
  size: PixelSize,
  orientation: number | undefined
): PixelSize {
  return orientation && orientation >= 5 && orientation <= 8
    ? { width: size.height, height: size.width }
    : size
}

export async function blobImageSize(blob: Blob): Promise<PixelSize | null> {
  return imageSize(
    new Uint8Array(await blob.slice(0, IMAGE_HEADER_BYTES).arrayBuffer())
  )
}
