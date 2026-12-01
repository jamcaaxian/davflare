import * as React from "react"
import { SearchIcon } from "lucide-react"

import { ActionsSlot, BreadcrumbSlot } from "@/components/page-chrome"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { TransfersIndicator } from "@/features/transfers"
import { openCommandPalette } from "@/lib/commands"
import { useT } from "@/lib/i18n"

import { AccountMenu } from "./AccountMenu"

const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

/** Hairline under the bar only once content scrolls beneath it (scroll edge effect). */
function useScrolled(scroller: HTMLElement | null) {
  const [scrolled, setScrolled] = React.useState(false)
  React.useEffect(() => {
    if (!scroller) return
    const onScroll = () => setScrolled(scroller.scrollTop > 2)
    onScroll()
    scroller.addEventListener("scroll", onScroll, { passive: true })
    return () => scroller.removeEventListener("scroll", onScroll)
  }, [scroller])
  return scrolled
}

export function Topbar({ scroller }: { scroller: HTMLElement | null }) {
  const t = useT()
  const scrolled = useScrolled(scroller)

  return (
    <header
      data-scrolled={scrolled || undefined}
      className="relative z-20 flex h-14 shrink-0 items-center gap-2 px-3 transition-shadow duration-200 data-scrolled:shadow-[0_1px_0_var(--border)] md:h-[3.75rem] md:px-4"
    >
      <SidebarTrigger
        className="-ml-0.5 hidden text-muted-foreground md:inline-flex"
        aria-label={t("shell.toggleSidebar")}
      />
      <Separator
        orientation="vertical"
        className="mx-1 hidden h-4 md:block data-vertical:self-center"
      />
      <BreadcrumbSlot className="flex min-w-0 flex-1 items-center" />

      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          variant="ghost"
          onClick={openCommandPalette}
          aria-label={t("shell.search")}
          className="hidden h-8 w-56 justify-start gap-2 rounded-full bg-muted/70 px-3 text-[0.8125rem] font-normal text-muted-foreground hover:bg-muted lg:flex"
        >
          <SearchIcon className="size-4" />
          <span className="truncate">{t("shell.searchHint")}</span>
          <Kbd className="ml-auto h-5 bg-background/80 px-1.5 text-[0.6875rem] shadow-xs dark:bg-background/40">
            {isMac ? "⌘K" : "Ctrl K"}
          </Kbd>
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground lg:hidden"
          onClick={openCommandPalette}
          aria-label={t("shell.search")}
        >
          <SearchIcon />
        </Button>
        <ActionsSlot className="flex items-center gap-1.5 empty:hidden" />
        <TransfersIndicator />
        <div className="md:hidden">
          <AccountMenu variant="compact" />
        </div>
      </div>
    </header>
  )
}
