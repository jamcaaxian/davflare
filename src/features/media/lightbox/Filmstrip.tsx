import * as React from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import type { ListItem } from "@shared/api"
import { PlayIcon } from "lucide-react"

import { FileIcon } from "@/features/files"
import { useElementSize } from "@/hooks/use-element-size"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { FileThumbnail } from "../components/FileThumbnail"
import { mediaKind } from "../lib/kinds"

/**
 * Thumbnail strip under the stage: virtualised (thousands of items), the current item centred and
 * raised, the rest dimmed. Clicking a thumbnail jumps there.
 */
export function Filmstrip({
  items,
  index,
  onSelect,
  compact,
  reducedMotion,
}: {
  items: readonly ListItem[]
  index: number
  onSelect: (index: number) => void
  compact: boolean
  reducedMotion: boolean
}) {
  const t = useT()
  const [sizeRef, { width }] = useElementSize<HTMLDivElement>()
  const [scroller, setScroller] = React.useState<HTMLDivElement | null>(null)
  const ref = React.useCallback(
    (node: HTMLDivElement | null) => {
      sizeRef(node)
      setScroller(node)
    },
    [sizeRef]
  )
  const thumb = compact ? 38 : 50
  const gap = compact ? 3 : 4
  const pad = Math.max(0, width / 2 - thumb / 2)

  const virtualizer = useVirtualizer({
    horizontal: true,
    count: items.length,
    getScrollElement: () => scroller,
    estimateSize: () => thumb + gap,
    paddingStart: pad,
    paddingEnd: pad,
    overscan: 8,
    useFlushSync: false,
  })

  const previous = React.useRef<number | null>(null)
  React.useEffect(() => {
    if (!scroller || width === 0) return
    const jump =
      previous.current === null || Math.abs(previous.current - index) > 12
    previous.current = index
    scroller.scrollTo({
      left: index * (thumb + gap),
      behavior: jump || reducedMotion ? "instant" : "smooth",
    })
  }, [index, scroller, width, thumb, gap, reducedMotion])

  return (
    <div
      ref={ref}
      role="listbox"
      aria-label={t("media.viewer")}
      aria-orientation="horizontal"
      data-no-gesture
      className="relative w-full [scrollbar-width:none] overflow-x-auto overflow-y-hidden overscroll-contain [&::-webkit-scrollbar]:hidden"
      style={{
        height: thumb + 12,
        maskImage:
          "linear-gradient(to right, transparent, black 12%, black 88%, transparent)",
      }}
    >
      <div
        className="relative h-full"
        style={{ width: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((entry) => {
          const item = items[entry.index]!
          const active = entry.index === index
          const kind = mediaKind(item)
          return (
            <button
              key={item.key}
              type="button"
              role="option"
              aria-selected={active}
              aria-label={item.name}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelect(entry.index)}
              className={cn(
                "absolute top-1.5 overflow-hidden rounded-[9px] bg-muted outline-none",
                "transition-[opacity,transform,box-shadow] duration-200 ease-out-strong",
                "focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "z-10 opacity-100 ring-2 ring-foreground ring-offset-2 ring-offset-black"
                  : "scale-[0.86] opacity-55 hover-device:hover:scale-[0.92] hover-device:hover:opacity-90"
              )}
              style={{ left: entry.start, width: thumb, height: thumb }}
            >
              {kind ? (
                <FileThumbnail
                  item={item}
                  size="grid"
                  fallback={<FileIcon item={item} variant="tile" />}
                />
              ) : (
                <FileIcon item={item} variant="tile" className="bg-card" />
              )}
              {kind === "video" ? (
                <PlayIcon className="absolute right-1 bottom-1 size-2.5 fill-current text-foreground drop-shadow" />
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
