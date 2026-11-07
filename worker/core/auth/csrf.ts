/**
 * CSRF protection for cookie sessions. Browsers attach the session cookie to cross-site requests,
 * so every unsafe request from a session principal must prove it came from our own origin.
 * Basic/token callers are not affected (browsers never attach those automatically).
 */
import { forbidden } from "../http"
import type { Principal } from "./principal"

const UNSAFE_METHODS = new Set([
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "MKCOL",
  "COPY",
  "MOVE",
  "PROPPATCH",
  "LOCK",
  "UNLOCK",
])

export function isUnsafeMethod(method: string): boolean {
  return UNSAFE_METHODS.has(method.toUpperCase())
}

export function assertSameOrigin(request: Request, principal: Principal): void {
  if (principal.kind !== "owner" || principal.via !== "session") return
  if (!isUnsafeMethod(request.method)) return
  const expected = new URL(request.url).origin
  const origin = request.headers.get("Origin")
  if (origin !== null) {
    if (origin === expected) return
    throw forbidden("Cross-site request blocked", "csrf")
  }
  const referer = request.headers.get("Referer")
  if (referer) {
    try {
      if (new URL(referer).origin === expected) return
    } catch {
      // fall through
    }
  }
  throw forbidden("Cross-site request blocked", "csrf")
}
