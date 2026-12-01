import * as React from "react"

import { useT } from "@/lib/i18n"
import { fileUrl } from "@/lib/paths"

import { useMediaSrc } from "../lib/hooks"
import { isRaw } from "../lib/kinds"
import { SlideMessage } from "./SlideMessage"
import type { SlideProps } from "./types"

/** PDFs in the browser's own viewer, framed like a document on the stage. */
export function PdfSlide({ item, current, insets }: SlideProps) {
  const src = useMediaSrc(fileUrl(item.key))
  // Neighbours stay unloaded: a PDF viewer is heavy and starts downloading at once.
  const [activated, setActivated] = React.useState(current)
  if (current && !activated) setActivated(true)
  return (
    <div
      className="absolute inset-0 flex justify-center px-3 sm:px-6"
      style={{ paddingTop: insets.top + 4, paddingBottom: insets.bottom + 8 }}
      aria-hidden={!current}
    >
      <div
        data-no-gesture
        className="relative h-full w-full max-w-[64rem] overflow-hidden rounded-3xl bg-surface-sunken shadow-float ring-1 ring-foreground/10"
      >
        {activated && src ? (
          <iframe src={src} title={item.name} className="size-full border-0" />
        ) : null}
      </div>
    </div>
  )
}

/** Everything the browser cannot show: what it is, and a download. */
export function OtherSlide({ item, current }: SlideProps) {
  const t = useT()
  return (
    <div className="absolute inset-0" aria-hidden={!current}>
      <SlideMessage
        item={item}
        description={
          isRaw(item) ? t("media.rawHint") : t("media.noPreviewHint")
        }
      />
    </div>
  )
}
