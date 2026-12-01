import * as React from "react"
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ChevronRightIcon,
  CopyIcon,
  FolderInputIcon,
  FolderPlusIcon,
  HardDriveIcon,
} from "lucide-react"
import type { ListItem } from "@shared/api"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { filesApi } from "@/lib/api"
import { useLocale, useT } from "@/lib/i18n"
import { ancestorKeys, uniqueName } from "@/lib/paths"
import { cn } from "@/lib/utils"

import { sortItems } from "../../sort"
import { FolderGlyph } from "../FileIcon"
import { validateName } from "../../model/names"
import { copyItems, createFolder, moveItems } from "../../model/operations"
import { isSameOrInside } from "../../model/paste-plan"
import { folderPickerDialog } from "./store"

export function folderTreeQueryOptions(folder: string) {
  return queryOptions({
    queryKey: ["folder-tree", folder],
    queryFn: async ({ signal }) =>
      (await filesApi.list({ path: folder, signal })).items.filter(
        (item) => item.isDir
      ),
    staleTime: 30_000,
  })
}

export function FolderPickerHost() {
  const { payload, isOpen } = folderPickerDialog.use()
  if (!payload) return null
  return (
    <FolderPicker
      key={payload.nonce}
      mode={payload.mode}
      items={payload.items}
      from={payload.from}
      open={isOpen}
      onOpenChange={(open) => (open ? undefined : folderPickerDialog.close())}
    />
  )
}

interface TreeContext {
  selected: string
  expanded: ReadonlySet<string>
  from: string
  blocked: (key: string) => boolean
  creatingIn: string | null
  select: (key: string) => void
  toggle: (key: string) => void
  finishCreate: (name: string | null) => void
}

const TreeCtx = React.createContext<TreeContext | null>(null)

function FolderPicker({
  mode,
  items,
  from,
  open,
  onOpenChange,
}: {
  mode: "move" | "copy"
  items: readonly ListItem[]
  from: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useT()
  const queryClient = useQueryClient()
  const [selected, setSelected] = React.useState(from)
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(
    () => new Set(["", ...ancestorKeys(from ? `${from}/x` : "")])
  )
  const [creatingIn, setCreatingIn] = React.useState<string | null>(null)
  const [pending, setPending] = React.useState(false)

  const movedFolders = React.useMemo(
    () => items.filter((item) => item.isDir).map((item) => item.key),
    [items]
  )
  const blocked = React.useCallback(
    (key: string) => movedFolders.some((folder) => isSameOrInside(key, folder)),
    [movedFolders]
  )
  const sameFolder = mode === "move" && selected === from
  const disabled = pending || blocked(selected) || sameFolder

  const context = React.useMemo<TreeContext>(
    () => ({
      selected,
      expanded,
      from,
      blocked,
      creatingIn,
      select: setSelected,
      toggle: (key) =>
        setExpanded((previous) => {
          const next = new Set(previous)
          if (next.has(key)) next.delete(key)
          else next.add(key)
          return next
        }),
      finishCreate: (name) => {
        const parent = creatingIn
        setCreatingIn(null)
        if (parent === null || !name) return
        void createFolder(parent, name).then(async (key) => {
          if (!key) return
          await queryClient.invalidateQueries({
            queryKey: ["folder-tree", parent],
          })
          setSelected(key)
        })
      },
    }),
    [selected, expanded, from, blocked, creatingIn, queryClient]
  )

  async function confirm() {
    if (disabled) return
    setPending(true)
    const ok =
      mode === "move"
        ? await moveItems(items, selected)
        : await copyItems(items, selected)
    setPending(false)
    if (ok) onOpenChange(false)
  }

  const Icon = mode === "move" ? FolderInputIcon : CopyIcon
  const title =
    mode === "move"
      ? t("files.moveTitle", {
          count: items.length,
          name: items[0]?.name ?? "",
        })
      : t("files.copyTitle", {
          count: items.length,
          name: items[0]?.name ?? "",
        })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 sm:max-w-lg">
        <DialogHeader className="flex-row items-center gap-3.5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-muted">
            <Icon className="size-5" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <DialogTitle className="truncate">{title}</DialogTitle>
            <DialogDescription>
              {t("files.pickerDescription")}
            </DialogDescription>
          </div>
        </DialogHeader>

        <TreeCtx.Provider value={context}>
          <ScrollArea className="h-[min(22rem,50svh)] rounded-3xl bg-surface-sunken p-1.5">
            <div
              role="tree"
              aria-label={t("files.pickerDescription")}
              className="p-0.5"
            >
              <TreeNode folderKey="" name={t("files.root")} depth={0} root />
            </div>
          </ScrollArea>
        </TreeCtx.Provider>

        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            className="justify-start"
            disabled={blocked(selected)}
            onClick={() => {
              setExpanded((previous) => new Set(previous).add(selected))
              setCreatingIn(selected)
            }}
          >
            <FolderPlusIcon data-icon="inline-start" />
            {t("files.newFolderInside")}
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={disabled}
              onClick={() => void confirm()}
            >
              {pending ? <Spinner data-icon="inline-start" /> : null}
              {mode === "move" ? t("files.moveHere") : t("files.copyHere")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TreeNode({
  folderKey,
  name,
  depth,
  root = false,
}: {
  folderKey: string
  name: string
  depth: number
  root?: boolean
}) {
  const t = useT()
  const locale = useLocale()
  const ctx = React.useContext(TreeCtx)!
  const isExpanded = ctx.expanded.has(folderKey)
  const isBlocked = ctx.blocked(folderKey)
  const isSelected = ctx.selected === folderKey
  const query = useQuery({
    ...folderTreeQueryOptions(folderKey),
    enabled: isExpanded && !isBlocked,
  })
  const children = React.useMemo(
    () => (query.data ? sortItems(query.data, "name", "asc", locale) : []),
    [query.data, locale]
  )
  const hasChildren =
    !query.data || children.length > 0 || ctx.creatingIn === folderKey

  return (
    <div
      role="treeitem"
      aria-expanded={hasChildren ? isExpanded : undefined}
      aria-selected={isSelected}
    >
      <div
        className={cn(
          "group/row flex h-9 items-center gap-1 rounded-2xl pr-2 text-sm transition-colors",
          isSelected
            ? "bg-background shadow-card ring-1 ring-selection-ring"
            : "hover:bg-background/70",
          isBlocked && "opacity-45"
        )}
        style={{ paddingLeft: 4 + depth * 18 }}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label={name}
          onClick={() => ctx.toggle(folderKey)}
          disabled={isBlocked || !hasChildren}
          className="flex size-6 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground disabled:invisible"
        >
          {query.isFetching && isExpanded && !query.data ? (
            <Spinner className="size-3.5" />
          ) : (
            <ChevronRightIcon
              className={cn(
                "size-4 transition-transform duration-150 ease-out-strong",
                isExpanded && "rotate-90"
              )}
            />
          )}
        </button>
        <button
          type="button"
          disabled={isBlocked}
          onClick={() => ctx.select(folderKey)}
          onDoubleClick={() => ctx.toggle(folderKey)}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          {root ? (
            <HardDriveIcon className="size-[1.125rem] shrink-0 text-muted-foreground" />
          ) : (
            <FolderGlyph className="w-5 shrink-0" />
          )}
          <span className={cn("truncate", isSelected && "font-medium")}>
            {name}
          </span>
          {folderKey === ctx.from ? (
            <span className="ml-auto shrink-0 rounded-full bg-muted px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
              {t("files.currentLocation")}
            </span>
          ) : null}
        </button>
      </div>
      {isExpanded && !isBlocked ? (
        <div role="group">
          {ctx.creatingIn === folderKey ? (
            <NewFolderRow
              depth={depth + 1}
              taken={new Set(children.map((child) => child.name))}
            />
          ) : null}
          {children.map((child) => (
            <TreeNode
              key={child.key}
              folderKey={child.key}
              name={child.name}
              depth={depth + 1}
            />
          ))}
          {query.data &&
          children.length === 0 &&
          ctx.creatingIn !== folderKey ? (
            <p
              className="py-1.5 text-xs text-muted-foreground"
              style={{ paddingLeft: 34 + (depth + 1) * 18 }}
            >
              {t("files.noSubfolders")}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function NewFolderRow({
  depth,
  taken,
}: {
  depth: number
  taken: ReadonlySet<string>
}) {
  const t = useT()
  const ctx = React.useContext(TreeCtx)!
  const [value, setValue] = React.useState(() =>
    uniqueName(t("files.newFolderPlaceholder"), taken)
  )
  const problem = validateName(value, { taken })
  return (
    <div
      className="flex h-10 items-center gap-2 pr-2"
      style={{ paddingLeft: 32 + depth * 18 }}
    >
      <FolderGlyph className="w-5 shrink-0" />
      <Input
        autoFocus
        value={value}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault()
            if (!problem) ctx.finishCreate(value.trim())
          } else if (event.key === "Escape") {
            event.preventDefault()
            event.stopPropagation()
            ctx.finishCreate(null)
          }
        }}
        onBlur={() => ctx.finishCreate(problem ? null : value.trim())}
        aria-invalid={problem ? true : undefined}
        aria-label={t("files.newFolder")}
        className="h-8 bg-background"
      />
    </div>
  )
}
