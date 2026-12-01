import * as React from "react"

import { cn } from "@/lib/utils"

import { highlightSegments } from "./highlight"

/** `text` with the query's terms emphasised. Text nodes only — names never become markup. */
export const Highlight = React.memo(function Highlight({
  text,
  query,
  className,
}: {
  text: string
  query: string
  className?: string
}) {
  const segments = React.useMemo(
    () => highlightSegments(text, query),
    [text, query]
  )
  return (
    <span className={className}>
      {segments.map((segment, index) =>
        segment.match ? (
          <mark
            key={index}
            className={cn(
              "rounded-[0.25rem] bg-brand-soft px-px font-semibold text-foreground"
            )}
          >
            {segment.text}
          </mark>
        ) : (
          <React.Fragment key={index}>{segment.text}</React.Fragment>
        )
      )}
    </span>
  )
})
