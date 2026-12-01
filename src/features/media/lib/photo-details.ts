import type { MediaInfo } from "@shared/api/photos"

import { exifToMeta, type RawExif } from "./exif"
import { orientedSize, type PixelSize } from "./image-size"

/**
 * What the lightbox info panel shows about a photo, already formatted where the format does not
 * depend on the language (photography notation is universal: ƒ/1.8, 1/250 s, ISO 100, 26 mm).
 */
export interface PhotoDetails {
  camera?: string
  lens?: string
  aperture?: string
  shutter?: string
  iso?: string
  focalLength?: string
  /** ISO 8601 capture time (floating local time when the camera recorded no offset). */
  taken?: string
  /** The capture time carried a UTC offset ("+08:00"). */
  offset?: string
  width?: number
  height?: number
  megapixels?: string
  gps?: { lat: number; lng: number; text: string }
}

function trimNumber(value: number, digits = 1): string {
  return String(Number(value.toFixed(digits)))
}

/** 31.230416, 121.473701 → "31.2304° N, 121.4737° E". */
export function formatGps(lat: number, lng: number): string {
  const ns = lat >= 0 ? "N" : "S"
  const ew = lng >= 0 ? "E" : "W"
  return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lng).toFixed(4)}° ${ew}`
}

/** 12_192_768 px → "12.2 MP"; small images get no megapixel label. */
export function formatMegapixels(
  width: number,
  height: number
): string | undefined {
  const mp = (width * height) / 1_000_000
  if (mp < 0.1) return undefined
  return `${mp >= 10 ? Math.round(mp) : trimNumber(mp)} MP`
}

/**
 * Maps raw EXIF (read from the file header), the header's pixel size and the photo index entry
 * into display values. The index fills gaps (it is what the grid already knows); the file header
 * wins when both have a value because it is the source of truth.
 */
export function photoDetails(
  raw: RawExif | null,
  header: PixelSize | null,
  indexed?: MediaInfo
): PhotoDetails {
  const meta = exifToMeta(raw)
  const details: PhotoDetails = {}
  if (meta.camera) details.camera = meta.camera
  if (meta.lens) details.lens = meta.lens
  if (meta.fNumber) details.aperture = `ƒ/${trimNumber(meta.fNumber)}`
  if (meta.exposure) details.shutter = `${meta.exposure.replace(/s$/, "")} s`
  if (meta.iso) details.iso = `ISO ${meta.iso}`
  if (meta.focalLength) {
    const equivalent = raw?.FocalLengthIn35mmFormat
    details.focalLength =
      equivalent && Math.round(equivalent) !== Math.round(meta.focalLength)
        ? `${trimNumber(meta.focalLength)} mm (${Math.round(equivalent)} mm)`
        : `${trimNumber(meta.focalLength)} mm`
  }
  const taken = meta.taken ?? indexed?.taken
  if (taken) {
    details.taken = taken
    const offset = /([+-]\d{2}:\d{2}|Z)$/.exec(taken)?.[1]
    if (offset && offset !== "Z") details.offset = offset
  }
  const size = header
    ? orientedSize(header, raw?.Orientation)
    : indexed && indexed.w > 0
      ? { width: indexed.w, height: indexed.h }
      : null
  if (size) {
    details.width = size.width
    details.height = size.height
    const mp = formatMegapixels(size.width, size.height)
    if (mp) details.megapixels = mp
  }
  if (meta.gps)
    details.gps = { ...meta.gps, text: formatGps(meta.gps.lat, meta.gps.lng) }
  return details
}

/** Whether there is anything worth a "camera" section. */
export function hasCameraDetails(details: PhotoDetails): boolean {
  return Boolean(
    details.camera ||
    details.lens ||
    details.aperture ||
    details.shutter ||
    details.iso ||
    details.focalLength
  )
}
