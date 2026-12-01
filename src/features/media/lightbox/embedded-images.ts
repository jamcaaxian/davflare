import { getApiConfig } from "@/lib/api"

/**
 * Extension embed: `<img>` cannot send an Authorization header, so images that point into the drive
 * (`{baseUrl}/webdav/…`) are fetched with it and swapped for object URLs. No-op in web mode (the
 * session cookie authenticates plain image loads). Returns the cleanup (abort + revoke).
 */
export function hydrateEmbeddedImages(
  root: HTMLElement
): (() => void) | undefined {
  const { mode, baseUrl, headers } = getApiConfig()
  if (mode !== "embed" || !baseUrl) return undefined
  const prefix = `${baseUrl}/webdav/`
  const controller = new AbortController()
  const created: string[] = []
  for (const image of root.querySelectorAll<HTMLImageElement>("img")) {
    const src = image.getAttribute("src")
    if (!src?.startsWith(prefix)) continue
    fetch(src, {
      headers: headers(),
      credentials: "omit",
      signal: controller.signal,
    })
      .then((response) =>
        response.ok
          ? response.blob()
          : Promise.reject(new Error(String(response.status)))
      )
      .then((blob) => {
        if (controller.signal.aborted) return
        const url = URL.createObjectURL(blob)
        created.push(url)
        image.setAttribute("src", url)
      })
      .catch(() => undefined)
  }
  return () => {
    controller.abort()
    for (const url of created) URL.revokeObjectURL(url)
  }
}
