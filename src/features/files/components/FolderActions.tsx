import * as React from "react"
import { ChevronDownIcon, PlusIcon } from "lucide-react"

import {
  FileActionMenuItems,
  runFileAction,
} from "@/components/file-action-menu"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  fileActionLabel,
  useFileActions,
  type FileActionContext,
} from "@/lib/file-actions"
import { useT } from "@/lib/i18n"

/**
 * Top-bar actions for the folder being viewed: primary `toolbar` actions as buttons (Upload),
 * then the "New" menu with every `create` action.
 */
export function FolderActions({ folder }: { folder: string }) {
  const t = useT()
  const toolbarCtx = React.useMemo<FileActionContext>(
    () => ({ folder, items: [], surface: "toolbar" }),
    [folder]
  )
  const createCtx = React.useMemo<FileActionContext>(
    () => ({ folder, items: [], surface: "create" }),
    [folder]
  )
  const primary = useFileActions(toolbarCtx).filter((action) => action.primary)
  const createActions = useFileActions(createCtx)

  return (
    <div className="hidden items-center gap-1.5 md:flex">
      {createActions.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="secondary"
                size="sm"
                className="h-8 gap-1 pr-2.5 pl-2.5"
              >
                <PlusIcon className="size-4" />
                <span className="hidden sm:inline">{t("shell.new")}</span>
                <ChevronDownIcon className="hidden size-3.5 opacity-60 sm:block" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-56">
            <FileActionMenuItems ctx={createCtx} kind="dropdown" />
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {primary.map((action) => {
        const Icon = action.icon
        return (
          <Button
            key={action.id}
            size="sm"
            className="h-8 gap-1.5 px-3"
            onClick={() => void runFileAction(action, toolbarCtx)}
          >
            {Icon ? <Icon className="size-4" /> : null}
            <span className="hidden sm:inline">
              {fileActionLabel(action, toolbarCtx, t)}
            </span>
          </Button>
        )
      })}
    </div>
  )
}
