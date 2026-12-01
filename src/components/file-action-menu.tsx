import * as React from "react"
import { toast } from "sonner"

import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
} from "@/components/ui/context-menu"
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from "@/components/ui/dropdown-menu"
import { isApiError } from "@/lib/api"
import {
  fileActionLabel,
  groupFileActions,
  useFileActions,
  type FileAction,
  type FileActionContext,
} from "@/lib/file-actions"
import { translate, useT } from "@/lib/i18n"

/** Runs an action and turns failures into a toast (actions may still handle their own errors). */
export async function runFileAction(
  action: FileAction,
  ctx: FileActionContext
) {
  try {
    await action.run(ctx)
  } catch (error) {
    if ((error as Error)?.name === "AbortError") return
    toast.error(
      isApiError(error) ? error.message : translate("common.unknownError")
    )
  }
}

/**
 * Menu items for every action registered for `ctx.surface`, grouped with separators.
 * Use inside `<DropdownMenuContent>` (kind "dropdown") or `<ContextMenuContent>` (kind "context").
 */
export function FileActionMenuItems({
  ctx,
  kind,
  exclude,
}: {
  ctx: FileActionContext
  kind: "dropdown" | "context"
  /** Action ids rendered elsewhere (e.g. as primary buttons). */
  exclude?: readonly string[]
}) {
  const t = useT()
  const actions = useFileActions(ctx).filter(
    (action) => !exclude?.includes(action.id)
  )
  const groups = groupFileActions(actions)
  const Item = kind === "dropdown" ? DropdownMenuItem : ContextMenuItem
  const Separator =
    kind === "dropdown" ? DropdownMenuSeparator : ContextMenuSeparator
  const Shortcut =
    kind === "dropdown" ? DropdownMenuShortcut : ContextMenuShortcut

  return groups.map((group, index) => (
    <React.Fragment key={group[0].group}>
      {index > 0 ? <Separator /> : null}
      {group.map((action) => {
        const Icon = action.icon
        return (
          <Item
            key={action.id}
            variant={action.variant ?? "default"}
            onClick={() => void runFileAction(action, ctx)}
          >
            {Icon ? <Icon /> : null}
            {fileActionLabel(action, ctx, t)}
            {action.shortcut ? <Shortcut>{action.shortcut}</Shortcut> : null}
          </Item>
        )
      })}
    </React.Fragment>
  ))
}
