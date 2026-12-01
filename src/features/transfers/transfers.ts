/**
 * The app's transfer engine instance and its wiring to the browser and the rest of the app.
 * React-free: file actions, the command palette and other features call these functions directly.
 */
import { useStore } from "zustand"

import { handleUploadedFile } from "@/features/media"
import { apiUrl, filesApi, getApiConfig, sessionEvents } from "@/lib/api"

import { sleep, TransferEngine, type UploadBatch } from "./engine/engine"
import type { EntryKind } from "./engine/plan"
import { indexedDbResumeStore } from "./engine/resume-store"
import { createTransfersStore, type TransfersState } from "./engine/store"
import { xhrTransport } from "./engine/xhr"

/** Folder children straight from the API (the host swaps in a query-cache-aware version). */
export async function listChildrenFromApi(
  folder: string
): Promise<ReadonlyMap<string, EntryKind>> {
  const entries = new Map<string, EntryKind>()
  let cursor: string | undefined
  do {
    const page = await filesApi.list({ path: folder, limit: 1000, cursor })
    for (const item of page.items)
      entries.set(item.name, item.isDir ? "folder" : "file")
    cursor = page.nextCursor
  } while (cursor)
  return entries
}

const isOnline = () =>
  typeof navigator === "undefined" || navigator.onLine !== false

export const transfersStore = createTransfersStore()

export const transferEngine = new TransferEngine(transfersStore, {
  transport: xhrTransport,
  url: (path, query) => apiUrl(path, query),
  headers: () => getApiConfig().headers(),
  listChildren: listChildrenFromApi,
  statEtag: async (key) => {
    const stat = await filesApi.stat(key)
    return stat.kind === "file" ? stat.etag : null
  },
  resumeStore: indexedDbResumeStore(),
  now: () => Date.now(),
  random: Math.random,
  sleep,
  isOnline,
})

transferEngine.on((event) => {
  if (event.type === "uploaded" && event.etag) {
    // Thumbnails and photo metadata from the local bytes; media self-throttles and never throws.
    void Promise.resolve()
      .then(() =>
        handleUploadedFile(event.file, {
          key: event.key,
          etag: event.etag!,
          size: event.size,
        })
      )
      .catch(() => undefined)
  }
  if (event.type === "session-expired") sessionEvents.emitExpired()
})

if (typeof window !== "undefined") {
  window.addEventListener("online", () => transferEngine.setOnline(true))
  window.addEventListener("offline", () => transferEngine.setOnline(false))
}

/* -------------------------------------------------------------------------------------------- */
/* Store access for React                                                                        */

export function useTransfersState<T>(
  selector: (state: TransfersState) => T
): T {
  return useStore(transfersStore, selector)
}

export function setTransfersPanelOpen(open: boolean): void {
  transfersStore.setState({ panelOpen: open })
}

export function openTransfersPanel(): void {
  transfersStore.setState({ panelOpen: true, collapsed: false })
}

export function toggleTransfersCollapsed(): void {
  transfersStore.setState((state) => ({ collapsed: !state.collapsed }))
}

/** Local previews for tasks without an engine record (the dev demo). */
const previewFiles = new Map<string, File>()

export function registerPreviewFile(id: string, file: File): () => void {
  previewFiles.set(id, file)
  return () => previewFiles.delete(id)
}

export function getTransferFile(id: string): File | undefined {
  return transferEngine.getFile(id) ?? previewFiles.get(id)
}

export type { UploadBatch }
