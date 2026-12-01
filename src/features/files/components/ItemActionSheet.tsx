import * as React from "react"

import { runFileAction } from "@/components/file-action-menu"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { FileThumbnail } from "@/features/media"
import {
  fileActionLabel,
  groupFileActions,
  useFileActions,
  type FileActionContext,
} from "@/lib/file-actions"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { useItemMeta } from "./FileCard"
import { FileIcon } from "./FileIcon"

const ROW =
  "flex h-12 w-full items-center gap-3.5 rounded-2xl px-3 text-left text-[0.9375rem] font-medium outline-none transition-colors active:bg-muted focus-visible:bg-muted"

const FALLBACK: FileActionContext = {
  folder: "",
  items: [],
  surface: "context",
}

/** Long-press menu on phones: what was pressed, then its actions in their groups. */
export function ItemActionSheet({
  ctx,
  open,
  onOpenChange,
  onAction,
}: {
  ctx: FileActionContext | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** After an action ran from the sheet (the browser leaves selection mode). */
  onAction?: () => void
}) {
  const t = useT()
  const actions = useFileActions(ctx ?? FALLBACK)
  const item = ctx?.items.length === 1 ? ctx.items[0] : null
  return (
    <Drawer open={open && !!ctx} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerContent>
        {ctx ? (
          <>
            <DrawerHeader className="flex-row items-center gap-3.5 px-5 pt-3 pb-3 text-left">
              <span className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-tile shadow-card ring-1 ring-foreground/[0.05]">
                {item ? (
                  <FileThumbnail
                    item={item}
                    size="grid"
                    className="size-full object-cover"
                    fallback={<FileIcon item={item} variant="tile" />}
                  />
                ) : (
                  <span className="numeric text-[0.9375rem] font-semibold">
                    {ctx.items.length}
                  </span>
                )}
              </span>
              <div className="min-w-0">
                <DrawerTitle className="truncate text-base">
                  {item
                    ? item.name
                    : t("files.selectedCount", { count: ctx.items.length })}
                </DrawerTitle>
                {item ? <SheetMeta ctx={ctx} /> : null}
              </div>
            </DrawerHeader>
            <div className="flex max-h-[62svh] flex-col overflow-y-auto overscroll-contain px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
              {groupFileActions(actions).map((group, index) => (
                <React.Fragment key={group[0].group}>
                  {index > 0 ? (
                    <div
                      role="separator"
                      className="mx-3 my-1.5 h-px bg-border/70"
                    />
                  ) : null}
                  {group.map((action) => {
                    const Icon = action.icon
                    const destructive = action.variant === "destructive"
                    return (
                      <button
                        key={action.id}
                        type="button"
                        className={cn(ROW, destructive && "text-destructive")}
                        onClick={() => {
                          onOpenChange(false)
                          void runFileAction(action, ctx)
                          onAction?.()
                        }}
                      >
                        <span
                          className={cn(
                            "flex size-8 items-center justify-center rounded-xl bg-muted",
                            destructive && "bg-destructive/10"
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
  return (
    <DrawerDescription className="truncate numeric">{meta}</DrawerDescription>
  )
}
