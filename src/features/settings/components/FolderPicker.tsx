import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { ChevronRightIcon, FolderIcon, HomeIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { filesApi } from "@/lib/api"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

/**
 * Compact folder chooser for the token wizard: breadcrumb + subfolders of the current folder.
 * (The file browser has a full picker; this one only needs folders and stays dependency-free.)
 */
export function FolderPicker({
  initial,
  onPick,
  className,
}: {
  /** Folder to start in ("" = root). */
  initial?: string | null
  onPick: (folder: string) => void
  className?: string
}) {
  const t = useT()
  const [path, setPath] = React.useState(initial ?? "")
  const listing = useQuery({
    queryKey: ["folder-picker", path],
    queryFn: ({ signal }) => filesApi.list({ path, limit: 1000, signal }),
    staleTime: 30_000,
  })
  const folders = (listing.data?.items ?? []).filter((item) => item.isDir)
  const segments = path ? path.split("/") : []

  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl bg-surface-sunken ring-1 ring-foreground/[0.05]",
        className
      )}
    >
      <nav
        aria-label={t("settings.pickerTitle")}
        className="no-scrollbar flex items-center gap-0.5 overflow-x-auto border-b border-border/60 px-2 py-1.5 text-[0.8125rem]"
      >
        <Button
          variant="ghost"
          size="xs"
          className="shrink-0 text-muted-foreground"
          onClick={() => setPath("")}
        >
          <HomeIcon data-icon="inline-start" />
          {t("settings.pickerRoot")}
        </Button>
        {segments.map((segment, index) => (
          <React.Fragment key={index}>
            <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/60" />
            <Button
              variant="ghost"
              size="xs"
              className={cn(
                "shrink-0",
                index === segments.length - 1
                  ? "text-foreground"
                  : "text-muted-foreground"
              )}
              onClick={() => setPath(segments.slice(0, index + 1).join("/"))}
            >
              {segment}
            </Button>
          </React.Fragment>
        ))}
      </nav>

      <div className="max-h-56 overflow-y-auto p-1.5">
        {listing.isPending ? (
          <div className="space-y-1.5 p-1.5">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-8 rounded-xl" />
            ))}
          </div>
        ) : listing.isError ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            {t("settings.pickerFailed")}
          </p>
        ) : folders.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            {t("settings.pickerEmpty")}
          </p>
        ) : (
          <ul>
            {folders.map((folder) => (
              <li key={folder.key}>
                <button
                  type="button"
                  onClick={() => setPath(folder.key.replace(/\/+$/, ""))}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors outline-none hover:bg-muted focus-visible:bg-muted"
                >
                  <FolderIcon className="size-4 shrink-0 text-(--kind-folder)" />
                  <span className="min-w-0 flex-1 truncate">{folder.name}</span>
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/60" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-border/60 px-3 py-2">
        <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
          /{path}
        </span>
        <Button size="sm" onClick={() => onPick(path)}>
          {t("settings.pickerUse")}
        </Button>
      </div>
    </div>
  )
}
