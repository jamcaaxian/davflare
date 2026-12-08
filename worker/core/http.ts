import type { ApiErrorBody, ApiErrorCode } from "@shared/api/errors"
import type { PathProblem } from "@shared/paths"

/**
 * Throw from anywhere; the app's error boundary renders it.
 *
 * `/api/*` and `/mcp` negotiate the body: `Accept: application/json` ⇒ `ApiErrorBody`, otherwise
 * the message as text/plain (legacy clients print it). Other surfaces (WebDAV, pages) render their
 * own formats but reuse the status/message.
 */
export class HttpError extends Error {
  readonly status: number
  readonly code: ApiErrorCode | (string & {})
  readonly headers: Headers

  constructor(
    status: number,
    code: ApiErrorCode | (string & {}),
    message?: string,
    options: { headers?: HeadersInit; cause?: unknown } = {}
  ) {
    super(message ?? defaultMessage(status), { cause: options.cause })
    this.name = "HttpError"
    this.status = status
    this.code = code
    this.headers = new Headers(options.headers)
  }
}

function defaultMessage(status: number): string {
  switch (status) {
    case 400:
      return "Bad Request"
    case 401:
      return "Unauthorized"
    case 403:
      return "Forbidden"
    case 404:
      return "Not Found"
    case 405:
      return "Method Not Allowed"
    case 409:
      return "Conflict"
    case 410:
      return "Gone"
    case 412:
      return "Precondition Failed"
    case 413:
      return "Payload Too Large"
    case 429:
      return "Too Many Requests"
    case 501:
      return "Not Implemented"
    default:
      return status >= 500 ? "Internal Server Error" : "Error"
  }
}

export const badRequest = (
  message = "Bad Request",
  code: ApiErrorCode | (string & {}) = "bad_request"
) => new HttpError(400, code, message)
export const unauthorized = (
  message = "Unauthorized",
  code: ApiErrorCode | (string & {}) = "unauthorized"
) => new HttpError(401, code, message)
export const forbidden = (
  message = "Forbidden",
  code: ApiErrorCode | (string & {}) = "forbidden"
) => new HttpError(403, code, message)
export const notFound = (
  message = "Not Found",
  code: ApiErrorCode | (string & {}) = "not_found"
) => new HttpError(404, code, message)
export const conflict = (
  message = "Conflict",
  code: ApiErrorCode | (string & {}) = "conflict"
) => new HttpError(409, code, message)
export const notImplemented = (what: string) =>
  new HttpError(501, "not_implemented", `${what} is not implemented yet`)

/**
 * The client went away while the Worker was still reading its body (a cancelled or dropped upload):
 * the runtime fails the read with "Network connection lost". Nobody receives the answer and it is
 * not a server fault, so error boundaries answer `clientAborted` instead of logging a 500.
 */
export function isClientAbort(request: Request, error: unknown): boolean {
  if (request.signal?.aborted) return true
  return (
    error instanceof Error &&
    /network connection lost|client disconnected/i.test(error.message)
  )
}

/** Logs the abort as info and returns the 499 (nginx's "client closed request") to answer with. */
export function clientAborted(request: Request): HttpError {
  console.log(
    JSON.stringify({
      level: "info",
      msg: "client aborted",
      method: request.method,
      path: new URL(request.url).pathname,
    })
  )
  return new HttpError(499, "client_closed_request", "Client Closed Request")
}
export const tooManyObjects = (limit: number) =>
  new HttpError(
    400,
    "too_many_objects",
    `目录包含超过 ${limit} 个对象，请分批处理`
  )

/** Legacy messages for path problems (docs/API.md, legacy tests). */
const PATH_MESSAGES: Record<
  PathProblem,
  { code: ApiErrorCode; message: string }
> = {
  missing: { code: "missing_path", message: "缺少 path 参数" },
  invalid: { code: "invalid_path", message: "路径不合法" },
  internal: { code: "internal_path", message: "禁止访问内部目录" },
  directory: { code: "is_directory", message: "不能操作目录" },
}

export function pathError(
  problem: PathProblem,
  overrides: Partial<Record<PathProblem, string>> = {}
): HttpError {
  const { code, message } = PATH_MESSAGES[problem]
  return new HttpError(400, code, overrides[problem] ?? message)
}

/** Unwrap a `PathResult` or throw the legacy 400. */
export function expectKey(
  result: { ok: true; key: string } | { ok: false; problem: PathProblem },
  overrides?: Partial<Record<PathProblem, string>>
): string {
  if (!result.ok) throw pathError(result.problem, overrides)
  return result.key
}

/** JSON response with the legacy content type. */
export function json(
  body: unknown,
  status = 200,
  headers?: HeadersInit
): Response {
  const h = new Headers(headers)
  h.set("Content-Type", "application/json; charset=utf-8")
  return new Response(JSON.stringify(body), { status, headers: h })
}

export function text(
  message: string,
  status = 200,
  headers?: HeadersInit
): Response {
  const h = new Headers(headers)
  h.set("Content-Type", "text/plain; charset=utf-8")
  return new Response(message, { status, headers: h })
}

export function noContent(headers?: HeadersInit): Response {
  return new Response(null, { status: 204, headers })
}

export function wantsJson(request: Request): boolean {
  return (request.headers.get("Accept") ?? "")
    .toLowerCase()
    .includes("application/json")
}

/** Render an HttpError for `/api/*` and `/mcp` (negotiated body). */
export function apiErrorResponse(request: Request, error: HttpError): Response {
  const headers = new Headers(error.headers)
  headers.set("Cache-Control", "no-store")
  if (wantsJson(request)) {
    const body: ApiErrorBody = {
      error: { code: error.code, message: error.message },
    }
    return json(body, error.status, headers)
  }
  return text(error.message, error.status, headers)
}

/** Plain-text rendering (WebDAV and other non-API surfaces). */
export function textErrorResponse(error: HttpError): Response {
  const headers = new Headers(error.headers)
  headers.set("Cache-Control", "no-store")
  return text(error.message, error.status, headers)
}

/** Response for a disabled product surface (legacy featureDisabledResponse). */
export function featureDisabled(): Response {
  return new Response("Not Found", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  })
}
