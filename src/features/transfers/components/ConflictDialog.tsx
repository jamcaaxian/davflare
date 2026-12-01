import * as React from "react"
import { FileIcon as FileGlyphIcon, FolderIcon } from "lucide-react"
import { basename } from "@shared/paths"

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { useT } from "@/lib/i18n"

import type { ConflictChoice } from "../engine/plan"
import type { PendingConflict } from "../engine/store"
import { transfersStore, useTransfersState } from "../transfers"

function settle(
  pending: PendingConflict,
  choice: ConflictChoice | null,
  applyToAll: boolean
) {
  transfersStore.setState({ conflict: null })
  pending.resolve(choice ? { choice, applyToAll } : null)
}

function ConflictBody({ pending }: { pending: PendingConflict }) {
  const t = useT()
  const [applyToAll, setApplyToAll] = React.useState(false)
  const { conflict, remaining } = pending
  const folder = pending.folder
    ? basename(pending.folder)
    : t("transfers.rootFolder")
  const sameKind = conflict.incoming === conflict.existing
  const isFolder = conflict.incoming === "folder"

  const description = !sameKind
    ? t("transfers.conflictKindDescription", {
        folder,
        kind:
          conflict.existing === "folder"
            ? t("transfers.conflictKindFolder")
            : t("transfers.conflictKindFile"),
      })
    : isFolder
      ? t("transfers.conflictFolderDescription", { folder })
      : t("transfers.conflictDescription", { folder })

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogMedia className="bg-brand-soft text-brand-strong">
          {isFolder ? <FolderIcon /> : <FileGlyphIcon />}
        </AlertDialogMedia>
        <AlertDialogTitle className="break-all">
          {isFolder
            ? t("transfers.conflictFolderTitle", { name: conflict.name })
            : t("transfers.conflictFileTitle", { name: conflict.name })}
        </AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      {remaining > 0 ? (
        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-muted-foreground select-none">
          <Checkbox
            checked={applyToAll}
            onCheckedChange={(checked) => setApplyToAll(checked === true)}
          />
          {t("transfers.applyToAll", { count: remaining })}
        </label>
      ) : null}
      <AlertDialogFooter>
        <Button
          variant="ghost"
          onClick={() => settle(pending, "skip", applyToAll)}
        >
          {t("transfers.skip")}
        </Button>
        <Button
          variant={sameKind ? "outline" : "default"}
          onClick={() => settle(pending, "keepBoth", applyToAll)}
        >
          {t("transfers.keepBoth")}
        </Button>
        {sameKind ? (
          <Button onClick={() => settle(pending, "replace", applyToAll)}>
            {isFolder ? t("transfers.merge") : t("transfers.replace")}
          </Button>
        ) : null}
      </AlertDialogFooter>
    </>
  )
}

/** Asks about one name conflict at a time; dismissing cancels the whole upload. */
export function ConflictDialog() {
  const pending = useTransfersState((state) => state.conflict)
  // Keep the last question on screen while the dialog animates out.
  const [shown, setShown] = React.useState<PendingConflict | null>(pending)
  if (pending && pending !== shown) setShown(pending)

  return (
    <AlertDialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open && pending) settle(pending, null, false)
      }}
    >
      <AlertDialogContent>
        {shown ? (
          <ConflictBody
            key={`${shown.conflict.name}:${shown.remaining}`}
            pending={shown}
          />
        ) : null}
      </AlertDialogContent>
    </AlertDialog>
  )
}
