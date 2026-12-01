import * as React from "react"
import { createPortal } from "react-dom"

/**
 * Page chrome slots: pages render their breadcrumb and actions anywhere in their tree and they
 * appear in the app top bar (portals), so the shell owns layout and pages own content.
 *
 *   <PageBreadcrumb><FolderBreadcrumbs folder={folder} /></PageBreadcrumb>
 *   <PageActions><Button>Upload</Button></PageActions>
 *   <PageTitle>Trash</PageTitle>   // document title + plain breadcrumb
 */

interface PageChromeState {
  breadcrumb: HTMLElement | null
  actions: HTMLElement | null
  setBreadcrumb: (element: HTMLElement | null) => void
  setActions: (element: HTMLElement | null) => void
}

const PageChromeContext = React.createContext<PageChromeState | null>(null)

export function PageChromeProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [breadcrumb, setBreadcrumb] = React.useState<HTMLElement | null>(null)
  const [actions, setActions] = React.useState<HTMLElement | null>(null)
  const value = React.useMemo(
    () => ({ breadcrumb, actions, setBreadcrumb, setActions }),
    [breadcrumb, actions]
  )
  return (
    <PageChromeContext.Provider value={value}>
      {children}
    </PageChromeContext.Provider>
  )
}

function useChrome() {
  return React.useContext(PageChromeContext)
}

/** Rendered by the top bar. */
export function BreadcrumbSlot({ className }: { className?: string }) {
  const chrome = useChrome()
  return <div ref={chrome?.setBreadcrumb} className={className} />
}

/** Rendered by the top bar. */
export function ActionsSlot({ className }: { className?: string }) {
  const chrome = useChrome()
  return <div ref={chrome?.setActions} className={className} />
}

export function PageBreadcrumb({ children }: { children: React.ReactNode }) {
  const target = useChrome()?.breadcrumb
  return target ? createPortal(children, target) : null
}

export function PageActions({ children }: { children: React.ReactNode }) {
  const target = useChrome()?.actions
  return target ? createPortal(children, target) : null
}

/** Sets `document.title`. */
export function useDocumentTitle(title: string | null | undefined) {
  React.useEffect(() => {
    if (!title) return
    const previous = document.title
    document.title = `${title} · Davflare`
    return () => {
      document.title = previous
    }
  }, [title])
}

/** Document title + a single-crumb breadcrumb for pages that are not folders. */
export function PageTitle({ children }: { children: string }) {
  useDocumentTitle(children)
  return (
    <PageBreadcrumb>
      <span className="truncate text-sm font-medium">{children}</span>
    </PageBreadcrumb>
  )
}
