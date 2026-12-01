import * as React from "react"
import type { ListItem } from "@shared/api"
import { unquoteEtag, type ThumbSize } from "@shared/api/thumbs"

import { legacyThumbUrl, thumbUrl } from "@/lib/paths"
import { cn } from "@/lib/utils"

import { useInView, useMediaSrc } from "../lib/hooks"
import { isThumbnailable } from "../lib/kinds"
import { refreshStaleExif } from "../lib/exif-refresh"
import { requestThumbnail } from "../lib/queue"
import { learnAspect, setThumb, useThumb } from "../lib/thumb-store"

export interface FileThumbnailProps {
  item: ListItem
  size: ThumbSize
  /** Rendered while no thumbnail exists (or for non-visual files). */
  fallback: React.ReactNode
  className?: string
}

/**
 * A file's picture, filling its box (`object-cover`):
 *   v2 thumbnail (native `<img>`, ETag-addressed and immutable) when known to exist — `item.media`
 *   means it does — otherwise the 144 px v1 thumbnail blurred as a placeholder (or `fallback`) while
 *   the generation queue probes for or builds the v2 one, and then fades in.
 */
export const FileThumbnail = React.memo(function FileThumbnail({
  item,
  size,
  fallback,
  className,
}: FileThumbnailProps) {
  const etag = item.etag ? unquoteEtag(item.etag) : null
  const eligible = !item.isDir && etag !== null && isThumbnailable(item)
  const thumb = useThumb(eligible ? etag : null)
  const [ref, inView] = useInView<HTMLDivElement>()
  const [broken, setBroken] = React.useState(false)
  const ready =
    eligible &&
    !broken &&
    (thumb.status === "ready" ||
      (item.media !== undefined && thumb.status !== "pending"))

  // Depend on "is a thumbnail wanted", not on the raw status: requesting flips unknown → pending, and
  // re-running the effect on that change would release a queued job (pending → unknown) and request it
  // again, forever (a render loop that froze grids with more tiles than the queue's concurrency).
  const wanted =
    eligible &&
    etag !== null &&
    inView &&
    !ready &&
    thumb.status !== "unsupported"
  React.useEffect(() => {
    if (!wanted || !etag) return
    return requestThumbnail(
      { key: item.key, etag, contentType: item.contentType, size: item.size },
      { probe: !broken }
    )
  }, [wanted, etag, broken, item.key, item.contentType, item.size])

  // Entries indexed before EXIF was read correctly get their capture date once they come into view.
  const staleMedia =
    inView && etag !== null && item.media?.exifStale ? item.media : null
  React.useEffect(() => {
    if (staleMedia && etag)
      refreshStaleExif({ key: item.key, etag, media: staleMedia })
  }, [staleMedia, etag, item.key])

  const remote = ready && etag ? (thumb.localUrl ?? thumbUrl(etag, size)) : null
  const src = useMediaSrc(remote)
  const placeholder = useMediaSrc(
    item.thumbnail && !item.isDir ? legacyThumbUrl(item.thumbnail) : null
  )
  const [loaded, setLoaded] = React.useState<string | null>(null)
  const isLoaded = src !== null && loaded === src

  return (
    <div
      ref={ref}
      className={cn("relative size-full overflow-hidden", className)}
    >
      {!isLoaded ? (
        placeholder ? (
          <img
            src={placeholder}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="absolute inset-0 size-full scale-110 object-cover blur-lg"
          />
        ) : (
          <div className="absolute inset-0">{fallback}</div>
        )
      ) : null}
      {src ? (
        <img
          key={src}
          src={src}
          alt=""
          decoding="async"
          loading="lazy"
          draggable={false}
          onLoad={(event) => {
            setLoaded(src)
            if (etag)
              learnAspect(
                etag,
                event.currentTarget.naturalWidth,
                event.currentTarget.naturalHeight
              )
          }}
          onError={() => {
            // The index said it exists but it does not (or the network failed): fall back and rebuild.
            if (etag) setThumb(etag, { status: "unknown" })
            setBroken(true)
          }}
          className={cn(
            "absolute inset-0 size-full object-cover transition-opacity duration-200 ease-out",
            isLoaded ? "opacity-100" : "opacity-0"
          )}
        />
      ) : null}
    </div>
  )
})
