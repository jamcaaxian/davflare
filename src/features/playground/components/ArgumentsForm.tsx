import * as React from "react"
import { FileUpIcon } from "lucide-react"
import { MCP_MAX_UPLOAD_BYTES } from "@shared/api"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { formatBytes } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import {
  fieldText,
  fileToBase64,
  formatDefault,
  parseJsonValue,
  setFieldValue,
  type Args,
  type FormField,
} from "../schema-form"

function FieldLabel({ field, htmlFor }: { field: FormField; htmlFor: string }) {
  const t = useT()
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-1">
      <label
        htmlFor={htmlFor}
        className="font-mono text-[0.8125rem] font-medium"
      >
        {field.name}
      </label>
      {field.required ? (
        <span className="text-[0.6875rem] font-medium text-brand-strong">
          {t("playground.required")}
        </span>
      ) : null}
      {field.defaultValue !== undefined ? (
        <span className="numeric text-[0.6875rem] text-muted-foreground">
          {t("playground.defaultValue", {
            value: formatDefault(field.defaultValue),
          })}
        </span>
      ) : null}
    </div>
  )
}

/** A nested JSON value (e.g. push `files`): edited as text, applied once it parses. */
function JsonField({
  field,
  id,
  value,
  onChange,
}: {
  field: FormField
  id: string
  value: unknown
  onChange: (value: unknown) => void
}) {
  const t = useT()
  const [text, setText] = React.useState(() =>
    value === undefined ? "" : JSON.stringify(value, null, 2)
  )
  const [invalid, setInvalid] = React.useState(false)
  return (
    <>
      <Textarea
        id={id}
        value={text}
        spellCheck={false}
        aria-invalid={invalid || undefined}
        placeholder={t("playground.jsonValue")}
        onChange={(event) => {
          const next = event.target.value
          setText(next)
          if (!next.trim()) {
            setInvalid(false)
            onChange(undefined)
            return
          }
          const parsed = parseJsonValue(next)
          setInvalid(!parsed.ok)
          if (parsed.ok) onChange(parsed.value)
        }}
        className="min-h-24 font-mono text-[0.8125rem]"
      />
      {invalid ? (
        <p
          className="px-1 text-xs text-destructive"
          data-json-error={field.name}
        >
          {t("playground.invalidJson")}
        </p>
      ) : null}
    </>
  )
}

function FieldControl({
  field,
  id,
  args,
  onArgs,
  describedBy,
}: {
  field: FormField
  id: string
  args: Args
  onArgs: (next: Args) => void
  describedBy?: string
}) {
  const t = useT()
  const locale = useLocale()
  const fileInput = React.useRef<HTMLInputElement>(null)
  const [fileNote, setFileNote] = React.useState<{
    text: string
    error: boolean
  } | null>(null)
  const text = fieldText(args, field)
  const common = {
    id,
    "aria-describedby": describedBy,
    "aria-required": field.required || undefined,
  }

  switch (field.kind) {
    case "boolean": {
      const value = args[field.name]
      const checked =
        typeof value === "boolean" ? value : field.defaultValue === true
      return (
        <div className="flex items-center gap-3 px-1">
          <Switch
            {...common}
            aria-label={field.name}
            checked={checked}
            onCheckedChange={(next) => onArgs(setFieldValue(args, field, next))}
          />
          <span className="font-mono numeric text-xs text-muted-foreground">
            {value === undefined
              ? `${t("playground.useDefault")} · ${String(checked)}`
              : String(checked)}
          </span>
        </div>
      )
    }
    case "enum":
      return (
        <NativeSelect
          {...common}
          className="w-full"
          value={text}
          onChange={(event) =>
            onArgs(setFieldValue(args, field, event.target.value))
          }
        >
          <NativeSelectOption value="">
            {field.defaultValue !== undefined
              ? `${t("playground.useDefault")} (${String(field.defaultValue)})`
              : "—"}
          </NativeSelectOption>
          {field.options?.map((option) => (
            <NativeSelectOption key={option} value={option}>
              {option}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )
    case "number":
      return (
        <Input
          {...common}
          type="number"
          inputMode="numeric"
          min={field.min}
          max={field.max}
          value={text}
          placeholder={
            field.min !== undefined && field.max !== undefined
              ? `${field.min}–${field.max}`
              : undefined
          }
          onChange={(event) =>
            onArgs(setFieldValue(args, field, event.target.value))
          }
          className="max-w-48 numeric"
        />
      )
    case "lines":
      return (
        <Textarea
          {...common}
          value={text}
          spellCheck={false}
          placeholder={t("playground.onePerLine")}
          onChange={(event) =>
            onArgs(setFieldValue(args, field, event.target.value))
          }
          className="min-h-20 font-mono text-[0.8125rem]"
        />
      )
    case "json":
      return (
        <JsonField
          field={field}
          id={id}
          value={args[field.name]}
          onChange={(value) => {
            const next = { ...args }
            if (value === undefined) delete next[field.name]
            else next[field.name] = value
            onArgs(next)
          }}
        />
      )
    case "multiline":
      return (
        <div className="space-y-2">
          <Textarea
            {...common}
            value={text}
            spellCheck={false}
            onChange={(event) =>
              onArgs(setFieldValue(args, field, event.target.value))
            }
            className="max-h-64 min-h-24 font-mono text-[0.8125rem]"
          />
          {field.acceptsFile ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInput}
                type="file"
                hidden
                onChange={async (event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ""
                  if (!file) return
                  const size = formatBytes(file.size, locale)
                  if (file.size > MCP_MAX_UPLOAD_BYTES) {
                    setFileNote({
                      text: t("playground.fileTooLarge", { size }),
                      error: true,
                    })
                    return
                  }
                  const content = await fileToBase64(file)
                  const next: Args = {
                    ...args,
                    [field.name]: content,
                    encoding: "base64",
                  }
                  if (typeof next.name !== "string" || !next.name)
                    next.name = file.name
                  onArgs(next)
                  setFileNote({
                    text: t("playground.fileLoaded", { name: file.name, size }),
                    error: false,
                  })
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInput.current?.click()}
              >
                <FileUpIcon data-icon="inline-start" />
                {t("playground.readFile")}
              </Button>
              {fileNote ? (
                <span
                  className={cn(
                    "text-xs text-pretty",
                    fileNote.error
                      ? "text-destructive"
                      : "text-muted-foreground"
                  )}
                >
                  {fileNote.text}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      )
    default:
      return (
        <Input
          {...common}
          value={text}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) =>
            onArgs(setFieldValue(args, field, event.target.value))
          }
          className={cn(field.mono && "font-mono text-[0.8125rem]")}
        />
      )
  }
}

export function ArgumentsForm({
  toolName,
  fields,
  args,
  onArgs,
}: {
  toolName: string
  fields: readonly FormField[]
  args: Args
  onArgs: (next: Args) => void
}) {
  const t = useT()
  const baseId = React.useId()
  if (fields.length === 0) {
    return (
      <p className="rounded-2xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">
        {t("playground.noArguments")}
      </p>
    )
  }
  return (
    <div className="grid gap-4">
      {fields.map((field) => {
        const id = `${baseId}-${toolName}-${field.name}`
        const hintId = field.description ? `${id}-hint` : undefined
        return (
          <div
            key={`${toolName}-${field.name}`}
            className="space-y-1.5"
            data-field={field.name}
          >
            <FieldLabel field={field} htmlFor={id} />
            <FieldControl
              field={field}
              id={id}
              args={args}
              onArgs={onArgs}
              describedBy={hintId}
            />
            {field.description ? (
              <p
                id={hintId}
                className="px-1 text-xs text-pretty text-muted-foreground"
              >
                {field.description}
              </p>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
