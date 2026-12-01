import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"
import { ancestorKeys, basename, parentKey } from "@shared/paths"

import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import {
  folderQueryKey,
  folderQueryOptions,
  mergeListPages,
} from "@/features/files"
import { useIsMobile } from "@/hooks/use-mobile"
import { usageQueryKey } from "@/lib/config"
import { useT } from "@/lib/i18n"

import type { EntryKind } from "../engine/plan"
import { transferErrorMessage } from "../format"
import {
  listChildrenFromApi,
  openTransfersPanel,
  setTransfersPanelOpen,
  transferEngine,
  transfersStore,
  useTransfersState,
} from "../transfers"
import { ConflictDialog } from "./ConflictDialog"
import { TransfersDock, TransfersMiniBar } from "./TransfersDock"
import { TransfersPanel } from "./TransfersPanel"

const INVALIDATE_DELAY_MS = 600
const ANNOUNCE_GAP_MS = 2500

/** Connects the engine to the query cache, router, toasts and screen readers. */
function useEngineBridge(
  announce: (message: string) => void,
  isMobile: boolean
) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const t = useT()
  // Read inside the engine listener without resubscribing on every breakpoint change.
  const mobileRef = React.useRef(isMobile)
  React.useEffect(() => {
    mobileRef.current = isMobile
  }, [isMobile])
  /** Desktop shows progress and results in the dock while it is open; toasts would repeat it. */
  const dockShowing = () =>
    !mobileRef.current && transfersStore.getState().panelOpen

  React.useEffect(() => {
    transferEngine.setDeps({
      // A folder already listed on screen answers conflict checks without a request.
      listChildren: async (folder) => {
        const data = queryClient.getQueryData(
          folderQueryOptions(folder).queryKey
        )
        if (
          data?.pages.length &&
          !data.pages[data.pages.length - 1]?.nextCursor
        ) {
          const entries = new Map<string, EntryKind>()
          for (const item of mergeListPages(data.pages))
            entries.set(item.name, item.isDir ? "folder" : "file")
          return entries
        }
        return listChildrenFromApi(folder)
      },
      resolveConflict: (conflict, remaining, folder) =>
        new Promise((resolve) =>
          transfersStore.setState({
            conflict: { conflict, remaining, folder, resolve },
          })
        ),
    })
  }, [queryClient])

  React.useEffect(() => {
    const dirs = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | null = null
    const invalidate = () => {
      timer = null
      for (const dir of dirs)
        void queryClient.invalidateQueries({ queryKey: folderQueryKey(dir) })
      dirs.clear()
    }
    const label = (folder: string) =>
      folder ? basename(folder) : t("transfers.rootFolder")
    const openFolder = (folder: string) =>
      void navigate({ to: "/files/$", params: { _splat: folder } })

    return transferEngine.on((event) => {
      switch (event.type) {
        case "uploaded": {
          const dir = parentKey(event.key)
          dirs.add(dir)
          dirs.add("")
          for (const ancestor of ancestorKeys(dir)) dirs.add(ancestor)
          timer ??= setTimeout(invalidate, INVALIDATE_DELAY_MS)
          break
        }
        case "batch-started": {
          // Progress lives in the dock (desktop, opened here) or the bar above the tab bar (phones).
          if (!mobileRef.current) openTransfersPanel()
          break
        }
        case "batch-settled": {
          const { batch } = event
          const id = `upload-${batch.id}`
          void queryClient.invalidateQueries({ queryKey: usageQueryKey })
          if (batch.completed === 0 && batch.failed === 0) {
            toast.dismiss(id)
            break
          }
          if (batch.failed === 0) {
            announce(
              t("transfers.liveUploaded", {
                count: batch.completed,
                folder: label(batch.folder),
              })
            )
            if (dockShowing()) {
              toast.dismiss(id)
              break
            }
            toast.success(
              t("transfers.toastUploaded", { count: batch.completed }),
              {
                id,
                description: t("transfers.uploadedTo", {
                  folder: label(batch.folder),
                }),
                action: {
                  label: t("transfers.view"),
                  onClick: () => openFolder(batch.folder),
                },
              }
            )
          } else {
            const message =
              batch.completed > 0
                ? t("transfers.toastPartlyFailed", {
                    done: batch.completed,
                    failed: batch.failed,
                  })
                : t("transfers.toastAllFailed", { count: batch.failed })
            toast.error(message, {
              id,
              action: {
                label: t("transfers.show"),
                onClick: openTransfersPanel,
              },
            })
            announce(message)
          }
          break
        }
        case "failed":
          announce(
            t("transfers.liveFailed", {
              name: event.name,
              reason: transferErrorMessage(event.error, t),
            })
          )
          break
        case "session-expired":
          toast.warning(t("transfers.toastSessionExpired"), {
            id: "transfers-session",
          })
          break
      }
    })
  }, [queryClient, navigate, t, announce])
}

/** Leaving the page would drop uploads in flight: ask first. */
function useLeaveGuard() {
  React.useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if ((transfersStore.getState().summary.uploading ?? 0) === 0) return
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [])
}

/** Polite announcements, at most one every couple of seconds. */
function useAnnouncer(): [string, (message: string) => void] {
  const [message, setMessage] = React.useState("")
  const last = React.useRef(0)
  const announce = React.useCallback((next: string) => {
    const now = Date.now()
    if (now - last.current < ANNOUNCE_GAP_MS) return
    last.current = now
    setMessage(next)
  }, [])
  return [message, announce]
}

/** `?transfers-demo` in development fills the panel with sample transfers (for screenshots). */
function useDevDemo() {
  React.useEffect(() => {
    if (!import.meta.env.DEV) return
    if (!new URLSearchParams(window.location.search).has("transfers-demo"))
      return
    let stop: (() => void) | undefined
    let cancelled = false
    void import("../demo").then((module) =>
      module.startTransfersDemo().then((dispose) => {
        if (cancelled) dispose()
        else stop = dispose
      })
    )
    return () => {
      cancelled = true
      stop?.()
    }
  }, [])
}

/** Mounted once by the shell: engine bridge, conflict dialog, phone drawer, live region. */
export function TransfersHost() {
  const t = useT()
  const isMobile = useIsMobile()
  const open = useTransfersState((state) => state.panelOpen)
  const [announcement, announce] = useAnnouncer()
  useEngineBridge(announce, isMobile)
  useLeaveGuard()
  useDevDemo()

  return (
    <>
      <ConflictDialog />
      {isMobile ? (
        <Drawer
          open={open}
          onOpenChange={(next) => setTransfersPanelOpen(next)}
          showSwipeHandle
        >
          <DrawerContent>
            <DrawerTitle className="sr-only">
              {t("transfers.transfers")}
            </DrawerTitle>
            <div className="pb-[max(env(safe-area-inset-bottom),0.5rem)]">
              <TransfersPanel variant="sheet" />
            </div>
          </DrawerContent>
        </Drawer>
      ) : (
        <TransfersDock />
      )}
      {isMobile ? <TransfersMiniBar /> : null}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </>
  )
}
