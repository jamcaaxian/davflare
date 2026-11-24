import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import type { HostedImage, ImagesListResponse } from "@shared/api"

import { translate } from "@/lib/i18n"

import { imagesQueryKey, uploadImage, UploadError } from "../api"
import { checkImageFile } from "../lib/snippets"

export interface UploadEntry {
  id: number
  name: string
  size: number
  progress: number
  status: "uploading" | "failed"
  error?: string
  file: File
}

const CONCURRENCY = 3
let nextId = 1

/** Uploads dropped / picked / pasted images (3 at a time) and puts finished ones at the top of the gallery. */
export function useImageUploads() {
  const client = useQueryClient()
  const [entries, setEntries] = React.useState<UploadEntry[]>([])
  const queue = React.useRef<number[]>([])
  const running = React.useRef(0)
  const files = React.useRef(new Map<number, File>())
  const controllers = React.useRef(new Set<AbortController>())

  const patch = React.useCallback(
    (id: number, change: Partial<UploadEntry>) => {
      setEntries((all) =>
        all.map((entry) => (entry.id === id ? { ...entry, ...change } : entry))
      )
    },
    []
  )

  const pumpRef = React.useRef<() => void>(() => {})
  const pump = React.useCallback(() => {
    while (running.current < CONCURRENCY && queue.current.length > 0) {
      const id = queue.current.shift()!
      const file = files.current.get(id)
      if (!file) continue
      running.current++
      const controller = new AbortController()
      controllers.current.add(controller)
      uploadImage(
        file,
        (fraction) => patch(id, { progress: fraction }),
        controller.signal
      )
        .then((image: HostedImage) => {
          client.setQueryData<ImagesListResponse>(imagesQueryKey, (old) =>
            old
              ? {
                  ...old,
                  images: [
                    image,
                    ...old.images.filter((each) => each.id !== image.id),
                  ],
                }
              : old
          )
          files.current.delete(id)
          setEntries((all) => all.filter((entry) => entry.id !== id))
        })
        .catch((error: unknown) => {
          if ((error as Error)?.name === "AbortError") return
          const message =
            error instanceof UploadError && error.status !== 0
              ? error.message
              : translate("common.networkError")
          patch(id, { status: "failed", error: message })
        })
        .finally(() => {
          controllers.current.delete(controller)
          running.current--
          pumpRef.current()
        })
    }
  }, [client, patch])
  React.useEffect(() => {
    pumpRef.current = pump
  }, [pump])

  const add = React.useCallback(
    (picked: readonly File[]) => {
      const accepted: UploadEntry[] = []
      let rejected = 0
      for (const file of picked) {
        if (checkImageFile(file) !== "ok") {
          rejected++
          continue
        }
        const id = nextId++
        files.current.set(id, file)
        accepted.push({
          id,
          name: file.name,
          size: file.size,
          progress: 0,
          status: "uploading",
          file,
        })
      }
      if (rejected > 0)
        toast.error(translate("images.rejected", { count: rejected }))
      if (accepted.length === 0) return
      setEntries((all) => [...accepted, ...all])
      queue.current.push(...accepted.map((entry) => entry.id))
      pump()
    },
    [pump]
  )

  const retry = React.useCallback(
    (id: number) => {
      patch(id, { status: "uploading", progress: 0, error: undefined })
      queue.current.push(id)
      pump()
    },
    [patch, pump]
  )

  const dismiss = React.useCallback((id: number) => {
    files.current.delete(id)
    setEntries((all) => all.filter((entry) => entry.id !== id))
  }, [])

  React.useEffect(() => {
    const active = controllers.current
    return () => {
      for (const controller of active) controller.abort()
    }
  }, [])

  return { entries, add, retry, dismiss }
}
