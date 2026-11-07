import { notImplemented } from "../core/http"
import { createRouter } from "../hono"

/** A router that answers 501 `not_implemented` for every method and path (slice not landed yet). */
export function placeholderRouter(what: string) {
  const router = createRouter()
  router.all("*", () => {
    throw notImplemented(what)
  })
  return router
}
