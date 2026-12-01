import * as React from "react"
import { getRouteApi } from "@tanstack/react-router"

import {
  PageActions,
  PageBreadcrumb,
  useDocumentTitle,
} from "@/components/page-chrome"
import { SearchResults } from "@/features/search"
import { useT } from "@/lib/i18n"
import { usePrefs, type ViewMode } from "@/lib/prefs"
import { basename } from "@/lib/paths"

import { FolderActions } from "./components/FolderActions"
import { FolderBreadcrumbs } from "./components/FolderBreadcrumbs"
import { FolderBrowser } from "./components/FolderBrowser"

const filesRoute = getRouteApi("/_app/files/$")

/** `_splat` → folder key: no leading/trailing slashes ("" = root). */
export function folderFromSplat(splat: string | undefined): string {
  return (splat ?? "").replace(/^\/+|\/+$/g, "")
}

/** `/files/<folder>`: the folder browser, or search results inside it with `?q=`. */
export function FilesPage() {
  const t = useT()
  const { _splat } = filesRoute.useParams()
  const search = filesRoute.useSearch()
  const navigate = filesRoute.useNavigate()
  const folder = folderFromSplat(_splat)

  const preferredView = usePrefs((state) => state.view)
  const setPreferredView = usePrefs((state) => state.setView)
  const view: ViewMode = search.view ?? preferredView

  useDocumentTitle(
    search.q ? t("search.title") : folder ? basename(folder) : t("files.root")
  )

  const changeView = React.useCallback(
    (next: ViewMode) => {
      setPreferredView(next)
      if (search.view)
        void navigate({
          search: (previous) => ({ ...previous, view: undefined }),
          replace: true,
        })
    },
    [navigate, search.view, setPreferredView]
  )
  const clearPreview = React.useCallback(() => {
    void navigate({
      search: (previous) => ({ ...previous, preview: undefined }),
      replace: true,
    })
  }, [navigate])

  return (
    <>
      <PageBreadcrumb>
        <FolderBreadcrumbs folder={folder} />
      </PageBreadcrumb>
      <PageActions>
        <FolderActions folder={folder} />
      </PageActions>
      {search.q !== undefined ? (
        <SearchResults key={folder} folder={folder} query={search.q} />
      ) : (
        <FolderBrowser
          key={folder}
          folder={folder}
          view={view}
          onViewChange={changeView}
          preview={search.preview}
          onPreviewHandled={clearPreview}
        />
      )}
    </>
  )
}
