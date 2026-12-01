import type { PhotoMetaEntry } from "@shared/api/photos"

/**
 * EXIF via exifr's lite build, loaded on demand (it never ships in the main bundle). `readExif`
 * accepts a Blob/File (local bytes) or a same-origin URL, which exifr reads in small Range chunks.
 */
export interface RawExif {
  Make?: string
  Model?: string
  LensModel?: string
  LensMake?: string
  ISO?: number
  ISOSpeedRatings?: number | number[]
  FNumber?: number
  ExposureTime?: number
  FocalLength?: number
  FocalLengthIn35mmFormat?: number
  DateTimeOriginal?: string
  CreateDate?: string
  OffsetTimeOriginal?: string
  OffsetTime?: string
  Orientation?: number
  latitude?: number
  longitude?: number
  GPSLatitude?: number[]
  GPSLatitudeRef?: string
  GPSLongitude?: number[]
  GPSLongitudeRef?: string
}

const PICK = [
  "Make",
  "Model",
  "LensModel",
  "LensMake",
  "ISO",
  "ISOSpeedRatings",
  "FNumber",
  "ExposureTime",
  "FocalLength",
  "FocalLengthIn35mmFormat",
  "DateTimeOriginal",
  "CreateDate",
  "OffsetTimeOriginal",
  "OffsetTime",
  "Orientation",
  "GPSLatitude",
  "GPSLatitudeRef",
  "GPSLongitude",
  "GPSLongitudeRef",
]

export async function readExif(
  source: Blob | string | Uint8Array
): Promise<RawExif | null> {
  try {
    const exifr = (await import("exifr/dist/lite.esm.mjs")).default
    // The lite build has no tag dictionary, so `pick` (by name) throws: read the default blocks
    // (IFD0, EXIF, GPS) untranslated and keep the fields we use.
    const parsed = (await exifr.parse(source, {
      reviveValues: false,
      translateValues: false,
    })) as Record<string, unknown> | undefined
    if (!parsed) return null
    const raw: Record<string, unknown> = {}
    for (const key of [...PICK, "latitude", "longitude"])
      if (parsed[key] !== undefined) raw[key] = parsed[key]
    return raw as RawExif
  } catch {
    return null
  }
}

/** "2024:05:01 18:30:00" (+ "+08:00") → "2024-05-01T18:30:00+08:00"; floating local time without an offset. */
export function exifDateToIso(
  value: string | undefined,
  offset?: string
): string | undefined {
  if (!value) return undefined
  const match =
    /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(
      value.trim()
    )
  if (!match) return undefined
  const [, y, mo, d, h, mi, s = "00"] = match
  if (y === "0000" || mo === "00" || d === "00") return undefined
  const zone =
    offset && /^[+-]\d{2}:\d{2}$/.test(offset.trim()) ? offset.trim() : ""
  const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}${zone}`
  return Number.isNaN(new Date(iso).getTime()) ? undefined : iso
}

/** 0.004 → "1/250", 2.5 → "2.5s". */
export function formatExposure(
  seconds: number | undefined
): string | undefined {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return undefined
  if (seconds >= 1) return `${Number(seconds.toFixed(1))}s`
  return `1/${Math.round(1 / seconds)}`
}

function dms(
  parts: number[] | undefined,
  ref: string | undefined
): number | undefined {
  if (
    !parts ||
    parts.length < 3 ||
    parts.some((part) => !Number.isFinite(part))
  )
    return undefined
  const value = parts[0]! + parts[1]! / 60 + parts[2]! / 3600
  return ref === "S" || ref === "W" ? -value : value
}

function cleanText(value: string | undefined): string | undefined {
  const text = value?.replace(/\0/g, "").trim()
  return text ? text : undefined
}

/** "Canon" + "Canon EOS R5" → "Canon EOS R5"; "FUJIFILM" + "X100V" → "FUJIFILM X100V". */
export function cameraName(
  make: string | undefined,
  model: string | undefined
): string | undefined {
  const mk = cleanText(make)
  const md = cleanText(model)
  if (!md) return mk
  if (!mk || md.toLowerCase().startsWith(mk.toLowerCase().split(" ")[0]!))
    return md
  return `${mk} ${md}`
}

/** EXIF fields of a photo-index entry (dimensions and etag are added by the caller). */
export function exifToMeta(
  raw: RawExif | null
): Omit<PhotoMetaEntry, "etag" | "w" | "h"> {
  if (!raw) return {}
  const meta: Omit<PhotoMetaEntry, "etag" | "w" | "h"> = {}
  const taken =
    exifDateToIso(
      raw.DateTimeOriginal,
      raw.OffsetTimeOriginal ?? raw.OffsetTime
    ) ?? exifDateToIso(raw.CreateDate, raw.OffsetTime)
  if (taken) meta.taken = taken
  const camera = cameraName(raw.Make, raw.Model)
  if (camera) meta.camera = camera
  const lens = cleanText(raw.LensModel)
  if (lens) meta.lens = lens
  const iso =
    raw.ISO ??
    (Array.isArray(raw.ISOSpeedRatings)
      ? raw.ISOSpeedRatings[0]
      : raw.ISOSpeedRatings)
  if (typeof iso === "number" && iso > 0) meta.iso = iso
  if (typeof raw.FNumber === "number" && raw.FNumber > 0)
    meta.fNumber = Math.round(raw.FNumber * 10) / 10
  const exposure = formatExposure(raw.ExposureTime)
  if (exposure) meta.exposure = exposure
  if (typeof raw.FocalLength === "number" && raw.FocalLength > 0)
    meta.focalLength = Math.round(raw.FocalLength * 10) / 10
  const lat =
    typeof raw.latitude === "number"
      ? raw.latitude
      : dms(raw.GPSLatitude, raw.GPSLatitudeRef)
  const lng =
    typeof raw.longitude === "number"
      ? raw.longitude
      : dms(raw.GPSLongitude, raw.GPSLongitudeRef)
  if (
    lat !== undefined &&
    lng !== undefined &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    (lat !== 0 || lng !== 0)
  ) {
    meta.gps = {
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6,
    }
  }
  return meta
}
