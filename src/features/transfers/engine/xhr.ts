import { TransferHttpError } from "./errors"
import { abortError } from "./pool"
import type { Transport } from "./types"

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
    for (const [name, value] of Object.entries(request.headers)) xhr.setRequestHeader(name, value)

    const onAbort = () => xhr.abort()
    const cleanup = () => request.signal.removeEventListener("abort", onAbort)
    request.signal.addEventListener("abort", onAbort, { once: true })

    if (request.onProgress) {
      const report = request.onProgress
      xhr.upload.addEventListener("progress", (event) => report(event.loaded))
    }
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
      reject(abortError())
    })
    xhr.send(request.body ?? null)
  })
