import { CheckCircle2Icon, InfoIcon, RssIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ShareLinkPanel, copyText } from "@/features/shares"
import { useT } from "@/lib/i18n"

import { podcastFeedUrl, siteUrl } from "../lib/urls"

/** The finished state of every publish: the address with QR code, and a note when it has none yet. */
export function PublishResult({
  slug,
  sitesHost,
  summary,
  feed,
}: {
  slug: string
  sitesHost: string | null
  /** "42 files published", already formatted. */
  summary: string
  /** Podcast sites also expose an RSS feed. */
  feed?: boolean
}) {
  const t = useT()
  const url = siteUrl(sitesHost, slug)
  const feedUrl = feed ? podcastFeedUrl(sitesHost, slug) : null
  return (
    <section
      aria-live="polite"
      className="space-y-4"
      data-testid="publish-result"
    >
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-success/12 text-success">
          <CheckCircle2Icon className="size-5" />
        </span>
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-semibold">{t("sites.publishedTitle")}</h3>
          <p className="text-[0.8125rem] text-muted-foreground">{summary}</p>
        </div>
      </div>
      {url ? (
        <ShareLinkPanel url={url} />
      ) : (
        <Alert>
          <InfoIcon />
          <AlertTitle>{t("sites.noHostTitle")}</AlertTitle>
          <AlertDescription>
            {t("sites.publishedNoHost", { slug })}
          </AlertDescription>
        </Alert>
      )}
      {feedUrl ? (
        <div className="flex items-center gap-2 rounded-2xl bg-surface-sunken py-1.5 pr-1.5 pl-3.5">
          <RssIcon className="size-4 shrink-0 text-muted-foreground" />
          <span
            className="min-w-0 flex-1 truncate numeric text-[0.8125rem] select-all"
            data-testid="feed-url"
          >
            {feedUrl}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void copyText(feedUrl, t("sites.feedCopied"))}
          >
            {t("sites.copyFeed")}
          </Button>
        </div>
      ) : null}
    </section>
  )
}
