import * as React from "react"

import { getApiConfig } from "@/lib/api"

/* —— Visibility: one shared IntersectionObserver per root margin ——————————————————————— */

type Visibility = (visible: boolean) => void
const observers = new Map<
  string,
  { observer: IntersectionObserver; callbacks: Map<Element, Visibility> }
>()

function observe(
  element: Element,
  rootMargin: string,
  callback: Visibility
): () => void {
  let shared = observers.get(rootMargin)
  if (!shared) {
    const callbacks = new Map<Element, Visibility>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          callbacks.get(entry.target)?.(entry.isIntersecting)
      },
      { rootMargin }
    )
    shared = { observer, callbacks }
    observers.set(rootMargin, shared)
  }
  shared.callbacks.set(element, callback)
  shared.observer.observe(element)
  const current = shared
  return () => {
    current.callbacks.delete(element)
    current.observer.unobserve(element)
  }
}

/** Whether the element is within `rootMargin` of the viewport (always true without IntersectionObserver). */
export function useInView<T extends Element>(
  rootMargin = "400px"
): [React.RefCallback<T>, boolean] {
  const supported = typeof IntersectionObserver !== "undefined"
  const [visible, setVisible] = React.useState(!supported)
  const cleanup = React.useRef<(() => void) | null>(null)
  const ref = React.useCallback(
    (element: T | null) => {
      cleanup.current?.()
      cleanup.current = null
      if (element && supported)
        cleanup.current = observe(element, rootMargin, setVisible)
    },
    [rootMargin, supported]
  )
  return [ref, visible]
}

/* —— Offset of a virtualised list inside the app scroll container ————————————————————— */

export function useScrollMargin(
  element: HTMLElement | null,
  scroller: HTMLElement | null
): number {
  const [margin, setMargin] = React.useState(0)
  React.useLayoutEffect(() => {
    if (!element || !scroller) return
    const measure = () => {
      const next = Math.round(
        element.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top +
          scroller.scrollTop
      )
      setMargin((previous) => (previous === next ? previous : next))
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild)
    return () => observer.disconnect()
  }, [element, scroller])
  return margin
}

/* —— Media URLs that work in every API mode ——————————————————————————————————————————— */

/**
 * Web mode returns `url` unchanged (the session cookie authenticates native `<img>`/`<video>`
 * loads). Extension embed mode talks to another origin with an Authorization header, so the bytes
 * are fetched and handed out as an object URL instead.
 */
export function useMediaSrc(url: string | null): string | null {
  const embed = getApiConfig().mode === "embed"
  const [objectUrl, setObjectUrl] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!embed || !url) return
    const controller = new AbortController()
    let created: string | null = null
    fetch(url, {
      headers: getApiConfig().headers(),
      credentials: "omit",
      signal: controller.signal,
    })
      .then((response) =>
        response.ok
          ? response.blob()
          : Promise.reject(new Error(String(response.status)))
      )
      .then((blob) => {
        created = URL.createObjectURL(blob)
        setObjectUrl(created)
      })
      .catch(() => setObjectUrl(null))
    return () => {
      controller.abort()
      if (created) URL.revokeObjectURL(created)
    }
  }, [embed, url])
  return embed ? objectUrl : url
}

/* —— Media queries ————————————————————————————————————————————————————————————————— */

/** Live `matchMedia` result (false without matchMedia). */
export function useMediaQuery(query: string): boolean {
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      if (typeof window === "undefined" || !window.matchMedia)
        return () => undefined
      const list = window.matchMedia(query)
      list.addEventListener("change", onChange)
      return () => list.removeEventListener("change", onChange)
    },
    [query]
  )
  return React.useSyncExternalStore(
    subscribe,
    () =>
      typeof window !== "undefined" && window.matchMedia
        ? window.matchMedia(query).matches
        : false,
    () => false
  )
}
