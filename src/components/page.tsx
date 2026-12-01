import * as React from "react"
import { cn } from "@/lib/utils"

import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { PageBreadcrumb, useDocumentTitle } from "@/components/page-chrome"
import { useScrollContainer } from "@/components/scroll-container"
import { useT } from "@/lib/i18n"

/** Content column for non-browser pages: generous, centred, readable. */
export function PageContainer({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-6xl px-4 pt-6 pb-28 sm:px-6 md:pt-10 md:pb-12 lg:px-10",
        className
      )}
      {...props}
    />
  )
}

/**
 * Large page title (sets the document title too). Like iOS large titles, the small title in the
 * top bar only fades in once this heading has scrolled out of view, so it is never shown twice.
 */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
  className?: string
}) {
  useDocumentTitle(title)
  const scroller = useScrollContainer()
  const headingRef = React.useRef<HTMLHeadingElement>(null)
  const [collapsed, setCollapsed] = React.useState(false)

  React.useEffect(() => {
    const heading = headingRef.current
    if (!heading || !scroller || typeof IntersectionObserver === "undefined")
      return
    const observer = new IntersectionObserver(
      ([entry]) => setCollapsed(!entry.isIntersecting),
      {
        root: scroller,
      }
    )
    observer.observe(heading)
    return () => observer.disconnect()
  }, [scroller])

  return (
    <header
      className={cn(
        "mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between",
        className
      )}
    >
      <PageBreadcrumb>
        <span
          aria-hidden={!collapsed}
          data-visible={collapsed || undefined}
          className="translate-y-1 truncate text-[0.9375rem] font-semibold tracking-tight opacity-0 transition-[opacity,transform] duration-200 ease-out-strong data-visible:translate-y-0 data-visible:opacity-100"
        >
          {title}
        </span>
      </PageBreadcrumb>
      <div className="min-w-0 space-y-1.5">
        <h1 ref={headingRef} className="text-display">
          {title}
        </h1>
        {description ? (
          <p className="max-w-prose text-[0.9375rem] text-pretty text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      ) : null}
    </header>
  )
}

/**
 * A finished-looking page for a route whose feature has not landed yet.
 * TODO(owner of the route): replace with the real page.
 */
export function PlaceholderPage({
  title,
  description,
  icon: Icon,
  children,
}: {
  title: string
  description: string
  icon: React.ComponentType<{ className?: string }>
  children?: React.ReactNode
}) {
  const t = useT()
  return (
    <PageContainer>
      <PageHeader title={title} description={description} />
      <Empty className="min-h-[22rem] rounded-4xl border border-dashed bg-surface/60">
        <EmptyHeader>
          <EmptyMedia
            variant="icon"
            className="size-12 rounded-2xl bg-brand-soft text-brand-strong"
          >
            <Icon className="size-6" />
          </EmptyMedia>
          <EmptyTitle>{t("common.comingSoon")}</EmptyTitle>
          <EmptyDescription>{t("common.comingSoonHint")}</EmptyDescription>
        </EmptyHeader>
        {children ? <EmptyContent>{children}</EmptyContent> : null}
      </Empty>
    </PageContainer>
  )
}
