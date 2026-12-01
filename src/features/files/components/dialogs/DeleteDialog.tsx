import * as React from "react"
import { Trash2Icon } from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Spinner } from "@/components/ui/spinner"
import { useT } from "@/lib/i18n"

import { deletePermanently } from "../../model/operations"
import { deleteDialog } from "./store"

export function DeleteDialogHost() {
  const t = useT()
  const { payload, isOpen } = deleteDialog.use()
  const [pending, setPending] = React.useState(false)
  if (!payload) return null
  const items = payload.items

  return (
    <AlertDialog
      open={isOpen}
      onOpenChange={(open) => (open ? undefined : deleteDialog.close())}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia className="bg-destructive/10 text-destructive">
            <Trash2Icon />
          </AlertDialogMedia>
          <AlertDialogTitle>
            {t("files.deleteTitle", {
              count: items.length,
              name: items[0]?.name ?? "",
            })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t("files.deleteDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={async () => {
              setPending(true)
              await deletePermanently(items)
              setPending(false)
              deleteDialog.close()
            }}
          >
            {pending ? <Spinner data-icon="inline-start" /> : null}
            {t("files.deleteConfirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
