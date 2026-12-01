import { badRequest, HttpError } from "./http"

/** Read a JSON body. Bad JSON ⇒ 400 "Bad Request" (legacy). Bodies over `maxBytes` ⇒ 413. */
export async function readJson(
  request: Request,
  maxBytes = 1024 * 1024
): Promise<unknown> {
  const declared = Number(request.headers.get("Content-Length") ?? "")
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, "payload_too_large", "Payload Too Large")
  }
  const raw = await request.text()
  if (raw.length > maxBytes)
    throw new HttpError(413, "payload_too_large", "Payload Too Large")
  try {
    return JSON.parse(raw) as unknown
  } catch {
    throw badRequest()
  }
}

/** Like readJson, but an empty body yields `{}` instead of 400. */
export async function readJsonOrEmpty(
  request: Request,
  maxBytes?: number
): Promise<unknown> {
  if (!request.body) return {}
  const clone = request.clone()
  const raw = await clone.text()
  if (raw.trim() === "") return {}
  return readJson(request, maxBytes)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function stringField(
  obj: Record<string, unknown>,
  key: string
): string | undefined {
  const value = obj[key]
  return typeof value === "string" ? value : undefined
}

export function booleanField(
  obj: Record<string, unknown>,
  key: string
): boolean | undefined {
  const value = obj[key]
  return typeof value === "boolean" ? value : undefined
}

/** Legacy truthiness for flags passed as query params or JSON (`1`, `true`, `yes`). */
export function isTruthyParam(raw: unknown): boolean {
  if (raw === true || raw === 1) return true
  if (typeof raw !== "string") return false
  const value = raw.trim().toLowerCase()
  return value === "1" || value === "true" || value === "yes"
}

/** Strict integer in [min, max]; `null` when absent/empty, `undefined` when invalid. */
export function parseIntParam(
  raw: string | null,
  min: number,
  max: number
): number | null | undefined {
  if (raw === null || raw === "") return null
  if (!/^-?\d+$/.test(raw)) return undefined
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < min || value > max)
    return undefined
  return value
}
