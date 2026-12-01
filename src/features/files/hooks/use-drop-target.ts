import * as React from "react"

import {
  canDropInto,
  endItemDrag,
  uploadCollected,
  useDragState,
} from "../model/drag"
import { isExternalFileDrag, snapshotDrop } from "../model/drop"
import { goToFolder } from "../model/navigation"
import { copyItems, moveItems } from "../model/operations"

/** Hovering a folder this long during a drag opens it (Finder's spring-loaded folders). */
export const SPRING_LOAD_MS = 600

type DragKind = "items" | "files" | null

function dragKind(event: React.DragEvent, folder: string): DragKind {
  const items = useDragState.getState().items
  if (items) return canDropInto(items, folder) ? "items" : null
  return isExternalFileDrag(event.dataTransfer) ? "files" : null
}

/**
 * Makes an element accept our items (move; ⌥ copies) and files from the OS (upload) into `folder`.
 * Returns the highlight state and the handlers to spread on the element.
 */
export function useDropTarget(
  folder: string,
  { springLoad = false }: { springLoad?: boolean } = {}
) {
  const [active, setActive] = React.useState(false)
  const depth = React.useRef(0)
  const timer = React.useRef<number | undefined>(undefined)

  const stopTimer = () => {
    window.clearTimeout(timer.current)
    timer.current = undefined
  }

  React.useEffect(() => stopTimer, [])

  const handlers = {
    onDragEnter(event: React.DragEvent) {
      const kind = dragKind(event, folder)
      if (!kind) return
      event.preventDefault()
      event.stopPropagation()
      depth.current += 1
      setActive(true)
      useDragState.getState().setTarget(folder)
      if (springLoad && timer.current === undefined) {
        timer.current = window.setTimeout(() => {
          timer.current = undefined
          depth.current = 0
          setActive(false)
          useDragState.getState().setTarget(null)
          goToFolder({ folder })
        }, SPRING_LOAD_MS)
      }
    },
    onDragOver(event: React.DragEvent) {
      const kind = dragKind(event, folder)
      if (!kind) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect =
        kind === "files" || event.altKey ? "copy" : "move"
    },
    onDragLeave(event: React.DragEvent) {
      if (!active && depth.current === 0) return
      event.stopPropagation()
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) {
        setActive(false)
        stopTimer()
        if (useDragState.getState().target === folder)
          useDragState.getState().setTarget(null)
      }
    },
    onDrop(event: React.DragEvent) {
      const kind = dragKind(event, folder)
      depth.current = 0
      setActive(false)
      stopTimer()
      useDragState.getState().setTarget(null)
      if (!kind) return
      event.preventDefault()
      event.stopPropagation()
      if (kind === "items") {
        const items = useDragState.getState().items ?? []
        endItemDrag()
        void (event.altKey
          ? copyItems(items, folder)
          : moveItems(items, folder))
        return
      }
      const collect = snapshotDrop(event.dataTransfer)
      void collect().then((collected) => uploadCollected(folder, collected))
    },
  }

  return { active, handlers }
}
