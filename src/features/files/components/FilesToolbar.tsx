import { ArrowDownWideNarrowIcon, LayoutGridIcon, ListIcon } from "lucide-react"

import { SegmentedControl } from "@/components/segmented-control"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { useT, type MessageKey } from "@/lib/i18n"
import { usePrefs, type SortField, type SortOrder, type ViewMode } from "@/lib/prefs"

const SORT_LABELS: Record<SortField, MessageKey> = {
  name: "files.sortName",
  size: "files.sortSize",
  modified: "files.sortModified",
  type: "files.sortType",
}

export function FilesToolbar({
  folders,
  files,
  ready,
  loadingMore,
  view,
  onViewChange,
}: {
  folders: number
  files: number
  /** False while loading or after an error: the summary would be misleading. */
  ready: boolean
  loadingMore: boolean
  view: ViewMode
  onViewChange: (view: ViewMode) => void
}) {
  const t = useT()
  const sort = usePrefs((state) => state.sort)
  const order = usePrefs((state) => state.order)
  const setSort = usePrefs((state) => state.setSort)

  return (
    <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
      <p className="numeric flex min-w-0 items-center gap-2 text-[0.8125rem] text-muted-foreground" aria-live="polite">
        {ready ? <span className="truncate">{t("files.summary", { folders, files })}</span> : null}
        {loadingMore ? <Spinner className="size-3.5" aria-label={t("files.loadingMore")} /> : null}
      </p>

      <div className="flex shrink-0 items-center gap-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2.5 text-[0.8125rem] text-muted-foreground">
                <ArrowDownWideNarrowIcon className="size-4" />
                <span className="hidden sm:inline">{t(SORT_LABELS[sort])}</span>
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t("files.sortBy")}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={sort} onValueChange={(value) => setSort(value as SortField, order)}>
                {(Object.keys(SORT_LABELS) as SortField[]).map((field) => (
                  <DropdownMenuRadioItem key={field} value={field}>
                    {t(SORT_LABELS[field])}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={order} onValueChange={(value) => setSort(sort, value as SortOrder)}>
              <DropdownMenuRadioItem value="asc">{t("files.ascending")}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="desc">{t("files.descending")}</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <SegmentedControl
          aria-label={t("files.view")}
          iconOnly
          value={view === "photos" ? "grid" : view}
          onValueChange={onViewChange}
          options={[
            { value: "grid", label: t("files.viewGrid"), icon: LayoutGridIcon },
            { value: "list", label: t("files.viewList"), icon: ListIcon },
          ]}
        />
      </div>
    </div>
  )
}
