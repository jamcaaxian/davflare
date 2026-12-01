import * as React from "react"
import { FolderPlusIcon, PencilLineIcon, TriangleAlertIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useT } from "@/lib/i18n"
import { basename, parentKey, uniqueName } from "@/lib/paths"

import { useFolder } from "../../hooks/use-folder"
import { extensionChange, stemSelection, validateName } from "../../model/names"
import { createFolder, renameItem } from "../../model/operations"
import { nameDialog, type NameDialogPayload } from "./store"

export function NameDialogHost() {
  const { payload, isOpen } = nameDialog.use()
  if (!payload) return null
  return (
    <NameDialog
      key={payload.nonce}
      payload={payload}
      open={isOpen}
      onOpenChange={(open) => (open ? undefined : nameDialog.close())}
    />
  )
}

function NameDialog({
  payload,
  open,
  onOpenChange,
}: {
  payload: NameDialogPayload
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useT()
  const renaming = payload.mode === "rename"
  const folder = renaming ? parentKey(payload.item.key) : payload.folder
  const listing = useFolder(folder)
  const taken = React.useMemo(
    () => new Set(listing.items.map((item) => item.name)),
    [listing.items]
  )

  const [initial] = React.useState(() =>
    renaming
      ? payload.item.name
      : uniqueName(t("files.newFolderPlaceholder"), taken)
  )
  const [value, setValue] = React.useState(initial)
  const [touched, setTouched] = React.useState(false)
  const [pending, setPending] = React.useState(false)

  const current = renaming ? payload.item.name : undefined
  const problem = validateName(value, { taken, current })
  const extension =
    renaming && !payload.item.isDir
      ? extensionChange(payload.item.name, value)
      : null

  const selectName = React.useCallback(
    (input: HTMLInputElement | null) => {
      if (!input) return
      const [start, end] = stemSelection(
        initial,
        renaming && payload.mode === "rename" ? payload.item.isDir : true
      )
      requestAnimationFrame(() => {
        input.focus()
        input.setSelectionRange(start, end)
      })
    },
    // The initial selection only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setTouched(true)
    if (problem || pending) return
    const name = value.trim()
    if (renaming && name === payload.item.name) {
      onOpenChange(false)
      return
    }
    setPending(true)
    const ok = renaming
      ? await renameItem(payload.item, name)
      : (await createFolder(folder, name)) !== null
    setPending(false)
    if (ok) onOpenChange(false)
  }

  const Icon = renaming ? PencilLineIcon : FolderPlusIcon
  const showError =
    touched || (value !== initial && problem !== "files.nameEmpty")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[26rem]">
        <form onSubmit={submit} className="grid gap-6">
          <DialogHeader className="flex-row items-center gap-3.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-muted text-foreground">
              <Icon className="size-5" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <DialogTitle>
                {renaming ? t("files.renameTitle") : t("files.newFolderTitle")}
              </DialogTitle>
              <DialogDescription className="truncate">
                {renaming
                  ? payload.item.name
                  : t("files.newFolderDescription", {
                      folder: folder ? basename(folder) : t("files.root"),
                    })}
              </DialogDescription>
            </div>
          </DialogHeader>

          <Field data-invalid={showError && problem ? true : undefined}>
            <FieldLabel htmlFor="files-name-input" className="sr-only">
              {t("files.nameLabel")}
            </FieldLabel>
            <Input
              id="files-name-input"
              ref={selectName}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onBlur={() => setTouched(true)}
              aria-invalid={showError && problem ? true : undefined}
              autoComplete="off"
              spellCheck={false}
              className="h-10"
            />
            {showError && problem ? (
              <FieldError>{t(problem)}</FieldError>
            ) : extension ? (
              <p
                className="flex items-start gap-1.5 text-xs text-muted-foreground"
                role="status"
              >
                <TriangleAlertIcon className="mt-px size-3.5 shrink-0 text-warning" />
                {t("files.extensionChange", extension)}
              </p>
            ) : null}
          </Field>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={pending || Boolean(problem)}>
              {pending ? <Spinner data-icon="inline-start" /> : null}
              {renaming ? t("common.rename") : t("files.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
