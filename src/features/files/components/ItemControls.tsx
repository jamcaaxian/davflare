import * as React from "react"
import { CheckIcon, EllipsisIcon } from "lucide-react"
import type { ListItem } from "@shared/api"

import { FileActionMenuItems } from "@/components/file-action-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { useItemInteraction } from "./browser-context"

/** Round selection check: empty ring on hover, filled brand disc when selected. */
export function SelectCheck({
  item,
  selected,
  visible,
  className,
}: {
  item: ListItem
  selected: boolean
  /** Always shown (touch selection mode). */
  visible?: boolean
  className?: string
}) {
  const t = useT()
  const interaction = useItemInteraction()
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={t("files.selectItem")}
      aria-pressed={selected}
      data-no-long-press
      data-selected={selected || undefined}
      data-visible={visible || undefined}
      onClick={(event) => {
        event.stopPropagation()
        interaction?.onToggle(item)
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      className={cn(
        "flex size-[1.375rem] items-center justify-center rounded-full outline-none",
        "bg-background/85 text-transparent shadow-[0_1px_3px_oklch(0_0_0/0.18)] ring-[1.5px] ring-foreground/25 backdrop-blur-sm",
        "opacity-0 transition-[opacity,background-color,transform] duration-150 ease-out-strong active:scale-90",
        "group-hover/item:opacity-100 data-visible:opacity-100",
        "data-selected:bg-brand data-selected:text-brand-foreground data-selected:opacity-100 data-selected:ring-brand",
        className
      )}
    >
      <CheckIcon className="size-3.5" strokeWidth={3} />
    </button>
  )
}

function coarsePointer(): boolean {
  return window.matchMedia?.("(pointer: coarse)").matches === true
}

/** "⋯" on an item: the same menu as right-click, for discoverability (a sheet on phones). */
export function ItemMenuButton({
  item,
  className,
}: {
  item: ListItem
  className?: string
}) {
  const t = useT()
  const interaction = useItemInteraction()
  const [open, setOpen] = React.useState(false)
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        if (next && interaction && coarsePointer()) {
          interaction.openSheet(item)
          return
        }
        if (next) interaction?.prepareMenu(item)
        setOpen(next)
      }}
    >
      <DropdownMenuTrigger
        aria-label={t("files.itemActions")}
        data-no-long-press
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        className={cn(
          "flex size-7 items-center justify-center rounded-full text-foreground/80 outline-none",
          "bg-background/80 shadow-[0_1px_3px_oklch(0_0_0/0.16)] backdrop-blur-sm transition-opacity duration-150 hover:text-foreground",
          "opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/40 data-popup-open:opacity-100",
          className
        )}
      >
        <EllipsisIcon className="size-4" />
      </DropdownMenuTrigger>
      {open && interaction ? (
        <DropdownMenuContent align="end" className="w-60">
          <FileActionMenuItems
            ctx={interaction.menuContext(item)}
            kind="dropdown"
          />
        </DropdownMenuContent>
      ) : null}
    </DropdownMenu>
  )
}
