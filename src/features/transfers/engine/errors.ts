import { parseRetryAfter } from "./retry"
import type { TransferErrorInfo, TransportResponse } from "./types"

/** A failed transfer request: HTTP status (0 = network), API error code and server message. */
export class TransferHttpError extends Error {
  readonly status: number
  readonly code: string
  /** Server-requested wait before retrying (`Retry-After`), if any. */
  readonly retryAfterMs: number | null

  constructor(
    status: number,
    code: string,
    message: string,
    retryAfterMs: number | null = null
  ) {
    super(message)
    this.name = "TransferHttpError"
    this.status = status
    this.code = code
    this.retryAfterMs = retryAfterMs
  }
}

const CODES: Record<number, string> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  408: "timeout",
  409: "conflict",
  411: "length_required",
  412: "precondition_failed",
  413: "payload_too_large",
  429: "rate_limited",
}

/** Reads the API error shapes: `{error:{code,message}}`, legacy `{error:"code"}` or plain text. */
export function errorFromResponse(
  response: TransportResponse,
  now: number = Date.now()
): TransferHttpError {
  const retryAfter = parseRetryAfter(response.header("Retry-After"), now)
  const fallbackCode =
    CODES[response.status] ?? (response.status >= 500 ? "internal" : "unknown")
  let code = fallbackCode
  let message = response.text.trim()
  try {
    const parsed = JSON.parse(response.text) as { error?: unknown }
    if (parsed && typeof parsed.error === "object" && parsed.error !== null) {
      const error = parsed.error as { code?: unknown; message?: unknown }
      if (typeof error.code === "string") code = error.code
      message = typeof error.message === "string" ? error.message : message
    } else if (typeof parsed?.error === "string") {
      code = parsed.error
      message = parsed.error
    }
  } catch {
    // plain-text body (legacy messages)
  }
  return new TransferHttpError(
    response.status,
    code,
    message || `HTTP ${response.status}`,
    retryAfter
  )
}

export function toErrorInfo(error: unknown): TransferErrorInfo {
  if (error instanceof TransferHttpError) {
    return { code: error.code, message: error.message, status: error.status }
  }
  return {
    code: "unknown",
    message: error instanceof Error ? error.message : String(error),
  }
}

/** The multipart upload no longer exists on the server (aborted or expired). */
export function isUploadGone(error: unknown): boolean {
  return (
    error instanceof TransferHttpError &&
    error.status === 404 &&
    error.code === "upload_not_found"
  )
}
