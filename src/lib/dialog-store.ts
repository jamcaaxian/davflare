import { create } from "zustand"

/**
 * Imperative dialogs: features expose `openXDialog(payload)` and mount one `<XHost/>` in the app
 * shell, so file actions can open dialogs without the browser page knowing about them.
 *
 *   const shareDialog = createDialogStore<ListItem>()
 *   shareDialog.open(item)                 // from a file action
 *   const { payload, isOpen } = shareDialog.use()   // inside SharesHost
 */
export function createDialogStore<Payload>() {
  const useStore = create<{
    payload: Payload | null
    isOpen: boolean
    set: (payload: Payload | null, isOpen: boolean) => void
  }>((set) => ({
    payload: null,
    isOpen: false,
    set: (payload, isOpen) => set({ payload, isOpen }),
  }))

  return {
    open(payload: Payload) {
      useStore.getState().set(payload, true)
    },
    /** Keeps the payload so the closing animation still has content to show. */
    close() {
      const { payload } = useStore.getState()
      useStore.getState().set(payload, false)
    },
    use() {
      const payload = useStore((state) => state.payload)
      const isOpen = useStore((state) => state.isOpen)
      return { payload, isOpen }
    },
    getState() {
      const { payload, isOpen } = useStore.getState()
      return { payload, isOpen }
    },
  }
}
