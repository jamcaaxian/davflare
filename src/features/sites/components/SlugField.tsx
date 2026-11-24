import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  LoaderCircleIcon,
} from "lucide-react"

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group"
import { useT } from "@/lib/i18n"

import type { SlugStatus } from "../hooks/use-slug-check"
import { kindMeta } from "../lib/kinds"
import type { SlugConflict } from "../lib/slug"

export function conflictText(
  t: ReturnType<typeof useT>,
  conflict: SlugConflict,
  slug: string
): string {
  switch (conflict.type) {
    case "kind":
      return t("sites.conflictKind", {
        slug,
        kind: conflict.existing
          ? t(kindMeta(conflict.existing).label)
          : t("sites.kindUnknown"),
      })
    case "source":
      return t("sites.conflictSource", { slug, source: conflict.source })
    case "static":
      return t("sites.conflictStatic", { slug })
  }
}

/**
 * The address input of every publish form: `host/` prefix, lower-cased as you type, and a live
 * status line (format problem, checking, free, or what an existing site would lose).
 */
export function SlugField({
  id,
  value,
  onChange,
  status,
  sitesHost,
  disabled,
  autoFocus,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  status: SlugStatus
  sitesHost: string | null
  disabled?: boolean
  autoFocus?: boolean
}) {
  const t = useT()
  const slug = value.trim().toLowerCase()
  const invalid = status.state === "problem" && status.problem === "invalid"
  return (
    <Field data-invalid={invalid ? true : undefined}>
      <FieldLabel htmlFor={id}>{t("sites.slugLabel")}</FieldLabel>
      <InputGroup>
        <InputGroupAddon>
          <InputGroupText className="numeric">
            {sitesHost ? `${sitesHost}/` : "/"}
          </InputGroupText>
        </InputGroupAddon>
        <InputGroupInput
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value.toLowerCase())}
          placeholder={t("sites.slugPlaceholder")}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={63}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={`${id}-status`}
          className="numeric"
        />
        <InputGroupAddon align="inline-end">
          {status.state === "checking" ? (
            <LoaderCircleIcon
              className="animate-spin text-muted-foreground"
              aria-hidden
            />
          ) : status.state === "free" ? (
            <CheckCircle2Icon className="text-success" aria-hidden />
          ) : status.state === "conflict" ? (
            <AlertTriangleIcon className="text-warning" aria-hidden />
          ) : null}
        </InputGroupAddon>
      </InputGroup>
      <div id={`${id}-status`} aria-live="polite" className="min-h-4">
        {invalid ? (
          <FieldError>{t("sites.slugInvalid")}</FieldError>
        ) : status.state === "conflict" ? (
          <p className="flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2 text-[0.8125rem] text-foreground">
            <AlertTriangleIcon
              className="mt-0.5 size-4 shrink-0 text-warning"
              aria-hidden
            />
            {conflictText(t, status.conflict, slug)}
          </p>
        ) : status.state === "free" ? (
          <FieldDescription>{t("sites.slugFree")}</FieldDescription>
        ) : status.state === "unknown" ? (
          <FieldDescription>{t("sites.slugUnchecked")}</FieldDescription>
        ) : (
          <FieldDescription>{t("sites.slugHint")}</FieldDescription>
        )}
      </div>
    </Field>
  )
}
