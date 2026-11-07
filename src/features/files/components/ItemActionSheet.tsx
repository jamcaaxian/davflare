import * as React from "react"
import { CircleCheckIcon } from "lucide-react"

import { runFileAction } from "@/components/file-action-menu"
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import { fileActionLabel, groupFileActions, useFileActions, type FileActionContext } from "@/lib/file-actions"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { FileIcon } from "./FileIcon"
import { useItemMeta } from "./FileCard"

const ROW =
  "flex h-12 w-full items-center gap-3.5 rounded-2xl px-3.5 text-left text-[0.9375rem] font-medium outline-none transition-colors active:bg-muted focus-visible:bg-muted"

/** Long-press menu on phones: the item, "Select", then its actions grouped. */
export function ItemActionSheet({
  ctx,
  open,
  onOpenChange,
  onSelect,
}: {
  ctx: FileActionContext | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: () => void
}) {
  const t = useT()
  const fallback = React.useMemo<FileActionContext>(() => ({ folder: "", items: [], surface: "context" }), [])
  const actions = useFileActions(ctx ?? fallback)
  const item = ctx?.items.length === 1 ? ctx.items[0] : null
  return (
    <Drawer open={open && !!ctx} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerContent>
        {ctx ? (
          <>
            <DrawerHeader className="flex-row items-center gap-3 text-left">
              {item ? (
                <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-tile">
                  <FileIcon item={item} variant="inline" className="size-6" />
                </span>
              ) : null}
              <div className="min-w-0">
                <DrawerTitle className="truncate">{item ? item.name : t("files.selectedCount", { count: ctx.items.length })}</DrawerTitle>
                {item ? <SheetMeta ctx={ctx} /> : null}
              </div>
            </DrawerHeader>
            <div className="flex max-h-[60svh] flex-col gap-1 overflow-y-auto p-3 pt-0 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
              <button
                type="button"
                className={ROW}
                onClick={() => {
                  onOpenChange(false)
                  onSelect()
                }}
              >
                <span className="flex size-8 items-center justify-center rounded-xl bg-muted">
                  <CircleCheckIcon className="size-[1.125rem]" />
                </span>
                {t("files.selectItem")}
              </button>
              {groupFileActions(actions).map((group) => (
                <React.Fragment key={group[0].group}>
                  <div className="mx-3.5 my-1 h-px bg-border/70" />
                  {group.map((action) => {
                    const Icon = action.icon
                    return (
                      <button
                        key={action.id}
                        type="button"
                        className={cn(ROW, action.variant === "destructive" && "text-destructive")}
                        onClick={() => {
                          onOpenChange(false)
                          void runFileAction(action, ctx)
                        }}
                      >
                        <span
                          className={cn(
                            "flex size-8 items-center justify-center rounded-xl bg-muted",
                            action.variant === "destructive" && "bg-destructive/10"
                          )}
                        >
                          {Icon ? <Icon className="size-[1.125rem]" /> : null}
                        </span>
                        {fileActionLabel(action, ctx, t)}
                      </button>
                    )
                  })}
                </React.Fragment>
              ))}
            </div>
          </>
        ) : null}
      </DrawerContent>
    </Drawer>
  )
}

function SheetMeta({ ctx }: { ctx: FileActionContext }) {
  const meta = useItemMeta(ctx.items[0])
  return <DrawerDescription className="numeric truncate">{meta}</DrawerDescription>
}
