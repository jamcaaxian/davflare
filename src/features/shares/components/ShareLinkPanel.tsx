import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  KeyRoundIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { useT } from "@/lib/i18n"

import { copyText } from "../lib/clipboard"
import { QrCode } from "./QrCode"

/**
 * A freshly made link: QR code beside the URL, with copy (with or without the extract code) and
 * open buttons. Shared by the share dialog and quick paste.
 */
export function ShareLinkPanel({
  url,
  code,
}: {
  url: string
  code?: string | null
}) {
  const t = useT()
  return (
    <div className="grid items-center gap-5 sm:grid-cols-[auto_1fr]">
      <QrCode
        value={url}
        size={152}
        label={t("shares.qr")}
        className="mx-auto"
      />
      <div className="min-w-0 space-y-3">
        <div className="rounded-2xl bg-surface-sunken px-3.5 py-2.5">
          <p
            data-testid="share-url"
            className="truncate numeric text-[0.8125rem] select-all"
          >
            {url}
          </p>
          {code ? (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <KeyRoundIcon className="size-3.5" />
              {t("shares.codeLabel")}
              <span
                data-testid="share-code"
                className="rounded-md bg-background px-1.5 py-0.5 numeric font-medium text-foreground select-all"
              >
                {code}
              </span>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void copyText(url, t("shares.linkCopied"))}>
            <CopyIcon data-icon="inline-start" />
            {t("shares.copyLink")}
          </Button>
          {code ? (
            <Button
              variant="secondary"
              onClick={() =>
                void copyText(
                  t("shares.linkWithCode", { url, code }),
                  t("shares.linkCopied")
                )
              }
            >
              <CheckIcon data-icon="inline-start" />
              {t("shares.copyWithCode")}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("shares.openLink")}
            nativeButton={false}
            render={<a href={url} target="_blank" rel="noopener noreferrer" />}
          >
            <ExternalLinkIcon />
          </Button>
        </div>
      </div>
    </div>
  )
}
