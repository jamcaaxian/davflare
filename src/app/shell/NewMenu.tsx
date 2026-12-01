import * as React from "react"
import { PlusIcon } from "lucide-react"

import { FileActionMenuItems } from "@/components/file-action-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SidebarMenuButton } from "@/components/ui/sidebar"
import { useFileActions, type FileActionContext } from "@/lib/file-actions"
import { useT } from "@/lib/i18n"

import { useCurrentFolder } from "./current-folder"

/** Sidebar "New" button: every `create` action for the folder on screen. */
export function NewMenu() {
  const t = useT()
  const folder = useCurrentFolder()
  const ctx = React.useMemo<FileActionContext>(
    () => ({ folder, items: [], surface: "create" }),
    [folder]
  )
  const actions = useFileActions(ctx)
  if (actions.length === 0) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <SidebarMenuButton
            tooltip={t("shell.new")}
            className="h-10 justify-start gap-2.5 rounded-2xl bg-background font-medium shadow-card ring-1 ring-foreground/5 hover:bg-background data-popup-open:bg-background dark:bg-sidebar-accent dark:ring-foreground/10"
          >
            <span className="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <PlusIcon className="size-3.5!" strokeWidth={2.5} />
            </span>
            <span>{t("shell.new")}</span>
          </SidebarMenuButton>
        }
      />
      <DropdownMenuContent align="start" sideOffset={6} className="w-60">
        <FileActionMenuItems ctx={ctx} kind="dropdown" />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
