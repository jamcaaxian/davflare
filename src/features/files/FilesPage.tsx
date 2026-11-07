import * as React from "react"
import { getRouteApi } from "@tanstack/react-router"

import { PageActions, PageBreadcrumb, useDocumentTitle } from "@/components/page-chrome"
import { useElementSize } from "@/hooks/use-element-size"
import { useLocale, useT } from "@/lib/i18n"
import { usePrefs, type ViewMode } from "@/lib/prefs"
import { basename } from "@/lib/paths"

import { FileBrowserContextMenu } from "./components/FileBrowserContextMenu"
import { FileGrid } from "./components/FileGrid"
import { FileList } from "./components/FileList"
import { FolderEmpty, FolderError, FolderSkeleton } from "./components/FileStates"
import { FilesToolbar } from "./components/FilesToolbar"
import { FolderActions } from "./components/FolderActions"
import { FolderBreadcrumbs } from "./components/FolderBreadcrumbs"
import { useFolder } from "./hooks/use-folder"
import { useOpenItem } from "./hooks/use-open-item"
import { sortItems } from "./sort"

const filesRoute = getRouteApi("/_app/files/$")

/** `_splat` → folder key: no leading/trailing slashes ("" = root). */
export function folderFromSplat(splat: string | undefined): string {
  return (splat ?? "").replace(/^\/+|\/+$/g, "")
}

export function FilesPage() {
  const t = useT()
  const locale = useLocale()
  const { _splat } = filesRoute.useParams()
  const search = filesRoute.useSearch()
  const navigate = filesRoute.useNavigate()
  const folder = folderFromSplat(_splat)

  const preferredView = usePrefs((state) => state.view)
  const setPreferredView = usePrefs((state) => state.setView)
  const density = usePrefs((state) => state.density)
  const sort = usePrefs((state) => state.sort)
  const order = usePrefs((state) => state.order)
  const view: ViewMode = search.view ?? preferredView

  useDocumentTitle(folder ? basename(folder) : t("files.root"))

  const listing = useFolder(folder)
  const items = React.useMemo(
    () => sortItems(listing.items, sort, order, locale),
    [listing.items, sort, order, locale]
  )
  const counts = React.useMemo(() => {
    let folders = 0
    for (const item of items) if (item.isDir) folders++
    return { folders, files: items.length - folders }
  }, [items])
  const openItem = useOpenItem(folder, items)
  const [sizeRef, { width }] = useElementSize<HTMLDivElement>()

  function changeView(next: ViewMode) {
    setPreferredView(next)
    if (search.view) void navigate({ search: (previous) => ({ ...previous, view: undefined }), replace: true })
  }

  let content: React.ReactNode
  if (listing.isPending) {
    content = <FolderSkeleton view={view} density={density} width={width} />
  } else if (listing.isError && items.length === 0) {
    content = <FolderError error={listing.error} onRetry={() => void listing.refetch()} />
  } else if (items.length === 0) {
    content = <FolderEmpty folder={folder} />
  } else if (view === "list") {
    content = <FileList items={items} density={density} onOpen={openItem} />
  } else {
    content = <FileGrid items={items} density={density} onOpen={openItem} />
  }

  return (
    <>
      <PageBreadcrumb>
        <FolderBreadcrumbs folder={folder} />
      </PageBreadcrumb>
      <PageActions>
        <FolderActions folder={folder} />
      </PageActions>

      <div ref={sizeRef} className="px-4 pt-4 pb-28 sm:px-6 md:pt-5 md:pb-10 lg:px-8">
        <FilesToolbar
          folders={counts.folders}
          files={counts.files}
          ready={!listing.isPending && items.length > 0}
          loadingMore={!listing.isPending && !listing.isComplete}
          view={view}
          onViewChange={changeView}
        />
        <FileBrowserContextMenu folder={folder} items={items} className="min-h-[50vh]">
          {content}
        </FileBrowserContextMenu>
      </div>
    </>
  )
}
