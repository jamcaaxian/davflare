import {
  ArrowDownWideNarrowIcon,
  ImagesIcon,
  LayoutGridIcon,
  ListIcon,
  PanelRightIcon,
} from "lucide-react"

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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useT, type MessageKey } from "@/lib/i18n"
import {
  usePrefs,
  type Density,
  type SortField,
  type SortOrder,
  type ViewMode,
} from "@/lib/prefs"
import { cn } from "@/lib/utils"

import { useMediaQuery } from "../hooks/use-media-query"
import { useInspector } from "../model/stores"
import { DOCK_QUERY } from "./Inspector"

const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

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
  const density = usePrefs((state) => state.density)
  const setSort = usePrefs((state) => state.setSort)
  const setDensity = usePrefs((state) => state.setDensity)

  return (
    <div
      className="mb-4 flex min-h-8 items-center justify-between gap-3"
      data-no-marquee
    >
      <p
        className="flex min-w-0 items-center gap-2 numeric text-[0.8125rem] text-muted-foreground"
        aria-live="polite"
      >
        {ready ? (
          <span className="truncate">
            {t("files.summary", { folders, files })}
          </span>
        ) : null}
        {loadingMore ? (
          <Spinner className="size-3.5" aria-label={t("files.loadingMore")} />
        ) : null}
      </p>

      <div className="flex shrink-0 items-center gap-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                aria-label={t("files.viewOptions")}
                className="h-8 gap-1.5 px-2.5 text-[0.8125rem] text-muted-foreground"
              >
                <ArrowDownWideNarrowIcon className="size-4" />
                <span className="hidden sm:inline">{t(SORT_LABELS[sort])}</span>
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t("files.sortBy")}</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={sort}
                onValueChange={(value) => setSort(value as SortField, order)}
              >
                {(Object.keys(SORT_LABELS) as SortField[]).map((field) => (
                  <DropdownMenuRadioItem key={field} value={field}>
                    {t(SORT_LABELS[field])}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={order}
              onValueChange={(value) => setSort(sort, value as SortOrder)}
            >
              <DropdownMenuRadioItem value="asc">
                {t("files.ascending")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="desc">
                {t("files.descending")}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t("files.density")}</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={density}
                onValueChange={(value) => setDensity(value as Density)}
              >
                <DropdownMenuRadioItem value="comfortable">
                  {t("files.densityComfortable")}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="compact">
                  {t("files.densityCompact")}
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <InspectorToggle />

        <SegmentedControl
          aria-label={t("files.view")}
          iconOnly
          value={view}
          onValueChange={onViewChange}
          options={[
            { value: "grid", label: t("files.viewGrid"), icon: LayoutGridIcon },
            { value: "list", label: t("files.viewList"), icon: ListIcon },
            { value: "photos", label: t("files.viewPhotos"), icon: ImagesIcon },
          ]}
        />
      </div>
    </div>
  )
}

/** Shows/hides the docked details column (wide screens only; ⌘I). */
function InspectorToggle() {
  const t = useT()
  const wide = useMediaQuery(DOCK_QUERY)
  const open = useInspector((state) => state.open)
  const setOpen = useInspector((state) => state.setOpen)
  if (!wide) return null
  const label = open ? t("files.hideDetails") : t("files.showDetails")
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            aria-pressed={open}
            onClick={() => setOpen(!open)}
            className={cn(
              "text-muted-foreground",
              open && "bg-muted text-foreground"
            )}
          />
        }
      >
        <PanelRightIcon />
      </TooltipTrigger>
      <TooltipContent>
        {label}{" "}
        <span className="ml-1 opacity-60">{isMac ? "⌘I" : "Ctrl+I"}</span>
      </TooltipContent>
    </Tooltip>
  )
}
