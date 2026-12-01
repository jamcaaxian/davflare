import * as React from "react"
import { CodeXmlIcon, ImageIcon, LinkIcon, Trash2Icon } from "lucide-react"
import { SiMarkdown } from "./markdown-icon"
import type { HostedImage } from "@shared/api"

import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useMediaSrc } from "@/features/media"
import { copyText } from "@/features/shares"
import { formatBytes } from "@/lib/format"
import { getApiConfig } from "@/lib/api"
import { useLocale, useT, type MessageKey } from "@/lib/i18n"

import { imageRawUrl } from "../api"
import { imageSnippet, type SnippetKind } from "../lib/snippets"

const COPY: Record<SnippetKind, { label: MessageKey; done: MessageKey }> = {
  url: { label: "images.copyUrl", done: "images.copiedUrl" },
  markdown: { label: "images.copyMarkdown", done: "images.copiedMarkdown" },
  html: { label: "images.copyHtml", done: "images.copiedHtml" },
}

function TileButton({
  label,
  children,
  ...props
}: { label: string } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="secondary"
            size="icon-sm"
            aria-label={label}
            className="bg-background/90 shadow-card hover:bg-background"
            {...props}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** A hosted image in the masonry: the picture, and copy URL / Markdown / HTML / delete on top of it. */
export const ImageTile = React.memo(function ImageTile({
  image,
  onDelete,
}: {
  image: HostedImage
  onDelete: (image: HostedImage) => void
}) {
  const t = useT()
  const locale = useLocale()
  const [broken, setBroken] = React.useState(false)
  const hasUrl = image.url !== null
  const embedded = getApiConfig().mode === "embed"
  const rawSrc = useMediaSrc(imageRawUrl(image.id))

  function copy(kind: SnippetKind) {
    const text = imageSnippet(image, kind)
    if (text) void copyText(text, t(COPY[kind].done))
  }

  return (
    <li data-testid="image-tile" className="group/tile mb-4 break-inside-avoid">
      <div className="relative overflow-hidden rounded-3xl bg-tile shadow-card ring-1 ring-foreground/[0.04] transition-shadow duration-200 ease-out-strong dark:ring-foreground/[0.08] hover-device:hover:shadow-card-hover">
        <a
          href={embedded ? undefined : imageRawUrl(image.id)}
          target={embedded ? undefined : "_blank"}
          rel="noopener noreferrer"
          aria-label={`${t("images.open")}: ${image.name}`}
          className="block outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
        >
          {broken ? (
            <span className="flex aspect-[4/3] items-center justify-center text-muted-foreground">
              <ImageIcon className="size-8" strokeWidth={1.4} />
            </span>
          ) : (
            <img
              src={rawSrc ?? undefined}
              alt={image.name}
              loading="lazy"
              decoding="async"
              onError={() => setBroken(true)}
              className="block h-auto w-full"
            />
          )}
        </a>
        <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-end gap-1.5 p-2.5 transition-opacity duration-150 hover-device:opacity-0 hover-device:group-focus-within/tile:opacity-100 hover-device:group-hover/tile:opacity-100">
          <div className="pointer-events-auto flex gap-1.5">
            {hasUrl ? (
              <>
                <TileButton
                  label={t(COPY.url.label)}
                  onClick={() => copy("url")}
                >
                  <LinkIcon />
                </TileButton>
                <TileButton
                  label={t(COPY.markdown.label)}
                  onClick={() => copy("markdown")}
                >
                  <SiMarkdown />
                </TileButton>
                <TileButton
                  label={t(COPY.html.label)}
                  onClick={() => copy("html")}
                >
                  <CodeXmlIcon />
                </TileButton>
              </>
            ) : null}
            <TileButton
              label={t("images.delete")}
              className="bg-background/90 shadow-card hover:bg-background hover:text-destructive"
              onClick={() => onDelete(image)}
            >
              <Trash2Icon />
            </TileButton>
          </div>
        </div>
      </div>
      <p className="mt-2 flex items-baseline justify-between gap-2 px-1.5 text-xs">
        <span className="truncate font-medium" title={image.name}>
          {image.name}
        </span>
        <span className="shrink-0 numeric text-muted-foreground">
          {formatBytes(image.size, locale)}
        </span>
      </p>
    </li>
  )
})
