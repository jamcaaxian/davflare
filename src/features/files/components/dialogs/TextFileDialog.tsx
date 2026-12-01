import * as React from "react"
import { FileTextIcon } from "lucide-react"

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
import { Kbd } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { useLocale, useT } from "@/lib/i18n"
import { formatNumber } from "@/lib/format"
import { basename } from "@/lib/paths"

import { validateName } from "../../model/names"
import { createTextFile } from "../../model/operations"
import { textFileDialog } from "./store"

const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

export function TextFileDialogHost() {
  const { payload, isOpen } = textFileDialog.use()
  if (!payload) return null
  return (
    <TextFileDialog
      key={payload.nonce}
      folder={payload.folder}
      open={isOpen}
      onOpenChange={(open) => (open ? undefined : textFileDialog.close())}
    />
  )
}

function TextFileDialog({
  folder,
  open,
  onOpenChange,
}: {
  folder: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useT()
  const locale = useLocale()
  const [name, setName] = React.useState(() => t("files.defaultTextName"))
  const [text, setText] = React.useState("")
  const [pending, setPending] = React.useState(false)
  const problem = validateName(name, { taken: new Set() })

  async function save() {
    if (problem || pending) return
    setPending(true)
    const saved = await createTextFile(folder, name.trim(), text)
    setPending(false)
    if (saved) onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 sm:max-w-2xl">
        <DialogHeader className="flex-row items-center gap-3.5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-kind-text/10 text-kind-text">
            <FileTextIcon className="size-5" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <DialogTitle>{t("files.newTextTitle")}</DialogTitle>
            <DialogDescription className="truncate">
              {t("files.newFolderDescription", {
                folder: folder ? basename(folder) : t("files.root"),
              })}
            </DialogDescription>
          </div>
        </DialogHeader>

        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <Field data-invalid={problem ? true : undefined}>
            <FieldLabel htmlFor="files-text-name">
              {t("files.fileNameLabel")}
            </FieldLabel>
            <Input
              id="files-text-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={problem ? true : undefined}
              autoComplete="off"
              spellCheck={false}
            />
            {problem ? <FieldError>{t(problem)}</FieldError> : null}
          </Field>
          <Textarea
            autoFocus
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                void save()
              }
            }}
            placeholder={t("files.textPlaceholder")}
            aria-label={t("files.newTextTitle")}
            className="field-sizing-fixed h-[min(22rem,45svh)] resize-none bg-surface-sunken font-mono text-[0.8125rem] leading-6"
          />
          <DialogFooter className="items-center sm:justify-between">
            <span className="hidden numeric text-xs text-muted-foreground sm:block">
              {t("files.characters", {
                count: formatNumber(text.length, locale),
              })}
            </span>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={pending || Boolean(problem)}>
                {pending ? <Spinner data-icon="inline-start" /> : null}
                {pending ? t("files.saving") : t("common.save")}
                {!pending ? (
                  <Kbd className="ml-1 hidden bg-primary-foreground/15 text-primary-foreground sm:inline-flex">
                    {isMac ? "⌘↵" : "Ctrl ↵"}
                  </Kbd>
                ) : null}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
