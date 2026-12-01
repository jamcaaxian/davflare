import { TransferHttpError } from "./errors"
import { abortError } from "./pool"
import type { Transport } from "./types"

/**
 * No byte moved (either way) and no response for this long ⇒ the request is treated as stalled:
 * it is aborted and fails as a retryable timeout. Without it a request on a lossy link (mainland
 * China → a far Cloudflare colo drops a third of the packets) could hang forever with no error,
 * which looks like "uploads don't work".
 */
export const STALL_TIMEOUT_MS = 60_000
const STALL_CHECK_MS = 5_000

/**
 * The browser transport. XHR (not fetch) because only XHR reports upload progress. Bodies are
 * `File`/`Blob` slices, so the browser streams them from disk instead of holding them in memory.
 */
export const xhrTransport: Transport = (request) =>
  new Promise((resolve, reject) => {
    if (request.signal.aborted) {
      reject(abortError())
      return
    }
    const xhr = new XMLHttpRequest()
    xhr.open(request.method, request.url, true)
    for (const [name, value] of Object.entries(request.headers))
      xhr.setRequestHeader(name, value)

    let lastActivity = Date.now()
    let stalled = false
    const touch = () => {
      lastActivity = Date.now()
    }
    const watchdog = setInterval(() => {
      if (Date.now() - lastActivity < STALL_TIMEOUT_MS) return
      stalled = true
      xhr.abort()
    }, STALL_CHECK_MS)

    const onAbort = () => xhr.abort()
    const cleanup = () => {
      clearInterval(watchdog)
      request.signal.removeEventListener("abort", onAbort)
    }
    request.signal.addEventListener("abort", onAbort, { once: true })

    const report = request.onProgress
    xhr.upload.addEventListener("progress", (event) => {
      touch()
      report?.(event.loaded)
    })
    xhr.upload.addEventListener("load", touch)
    xhr.addEventListener("progress", touch)
    xhr.addEventListener("load", () => {
      cleanup()
      resolve({
        status: xhr.status,
        text: typeof xhr.responseText === "string" ? xhr.responseText : "",
        header: (name) => xhr.getResponseHeader(name),
      })
    })
    xhr.addEventListener("error", () => {
      cleanup()
      reject(new TransferHttpError(0, "network", "Network error"))
    })
    xhr.addEventListener("timeout", () => {
      cleanup()
      reject(new TransferHttpError(0, "timeout", "Request timed out"))
    })
    xhr.addEventListener("abort", () => {
      cleanup()
      reject(
        stalled
          ? new TransferHttpError(0, "timeout", "No progress for a minute")
          : abortError()
      )
    })
    xhr.send(request.body ?? null)
  })
