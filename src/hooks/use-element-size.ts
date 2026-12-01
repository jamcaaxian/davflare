import * as React from "react"

/** Content-box size of an element, updated through ResizeObserver. */
export function useElementSize<T extends HTMLElement>(): [
  React.RefCallback<T>,
  { width: number; height: number },
] {
  const [size, setSize] = React.useState({ width: 0, height: 0 })
  const observer = React.useRef<ResizeObserver | null>(null)

  const ref = React.useCallback((element: T | null) => {
    observer.current?.disconnect()
    observer.current = null
    if (!element) return
    const update = (width: number, height: number) =>
      setSize((previous) =>
        previous.width === width && previous.height === height
          ? previous
          : { width, height }
      )
    update(element.clientWidth, element.clientHeight)
    if (typeof ResizeObserver === "undefined") return
    observer.current = new ResizeObserver(([entry]) => {
      const box = entry.contentRect
      update(Math.round(box.width), Math.round(box.height))
    })
    observer.current.observe(element)
  }, [])

  return [ref, size]
}
