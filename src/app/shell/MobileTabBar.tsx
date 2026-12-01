import * as React from "react"
import { Link, useRouterState } from "@tanstack/react-router"
import { EllipsisIcon, PlusIcon, SettingsIcon } from "lucide-react"

import { runFileAction } from "@/components/file-action-menu"
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { useFeatureFlags } from "@/lib/config"
import {
  fileActionLabel,
  useFileActions,
  type FileActionContext,
} from "@/lib/file-actions"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { useCurrentFolder } from "./current-folder"
import { isNavItemActive, NAV_SECTIONS, navLink, type NavItem } from "./nav"

const ALL_ITEMS = NAV_SECTIONS.flatMap((section) => section.items)
const TAB_IDS = ["files", "photos", "shares"] as const
const TABS = TAB_IDS.map((id) => ALL_ITEMS.find((item) => item.id === id)!)

function TabLink({ item, active }: { item: NavItem; active: boolean }) {
  const t = useT()
  const Icon = item.icon
  return (
    <Link
      {...navLink(item.id)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-full flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium transition-colors outline-none active:opacity-70",
        active ? "text-foreground" : "text-muted-foreground"
      )}
    >
      <Icon className={cn("size-[1.375rem]", active && "text-brand-strong")} />
      <span>{t(item.label)}</span>
    </Link>
  )
}

/** Phone navigation: three destinations, a central "New" button and "More". */
export function MobileTabBar() {
  const t = useT()
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const [createOpen, setCreateOpen] = React.useState(false)
  const [moreOpen, setMoreOpen] = React.useState(false)
  const moreActive =
    !TABS.some((item) => isNavItemActive(item, pathname)) &&
    pathname !== "/" &&
    !pathname.startsWith("/files")

  return (
    <>
      <nav
        aria-label={t("shell.more")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-background pb-safe shadow-[0_-8px_24px_-12px_oklch(0_0_0/0.12)] md:hidden"
      >
        <ul className="grid h-16 grid-cols-5 items-stretch">
          <li>
            <TabLink
              item={TABS[0]}
              active={isNavItemActive(TABS[0], pathname)}
            />
          </li>
          <li>
            <TabLink
              item={TABS[1]}
              active={isNavItemActive(TABS[1], pathname)}
            />
          </li>
          <li className="flex items-center justify-center">
            <button
              type="button"
              aria-label={t("shell.new")}
              onClick={() => setCreateOpen(true)}
              className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-float transition-transform duration-150 ease-out-strong outline-none focus-visible:ring-3 focus-visible:ring-ring/40 active:scale-95"
            >
              <PlusIcon className="size-6" strokeWidth={2.25} />
            </button>
          </li>
          <li>
            <TabLink
              item={TABS[2]}
              active={isNavItemActive(TABS[2], pathname)}
            />
          </li>
          <li>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className={cn(
                "flex h-full w-full flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium transition-colors outline-none active:opacity-70",
                moreActive ? "text-foreground" : "text-muted-foreground"
              )}
            >
              <EllipsisIcon
                className={cn(
                  "size-[1.375rem]",
                  moreActive && "text-brand-strong"
                )}
              />
              <span>{t("shell.more")}</span>
            </button>
          </li>
        </ul>
      </nav>

      <CreateDrawer open={createOpen} onOpenChange={setCreateOpen} />
      <MoreDrawer
        open={moreOpen}
        onOpenChange={setMoreOpen}
        pathname={pathname}
      />
    </>
  )
}

const DRAWER_ROW =
  "flex h-12 w-full items-center gap-3.5 rounded-2xl px-3.5 text-left text-[0.9375rem] font-medium outline-none transition-colors active:bg-muted focus-visible:bg-muted"

function DrawerRowContent({
  icon: Icon,
  label,
}: {
  icon?: React.ComponentType<{ className?: string }>
  label: string
}) {
  return (
    <>
      {Icon ? (
        <span className="flex size-8 items-center justify-center rounded-xl bg-muted text-foreground">
          <Icon className="size-[1.125rem]" />
        </span>
      ) : null}
      {label}
    </>
  )
}

function CreateDrawer({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useT()
  const folder = useCurrentFolder()
  const ctx = React.useMemo<FileActionContext>(
    () => ({ folder, items: [], surface: "create" }),
    [folder]
  )
  const actions = useFileActions(ctx)
  return (
    <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{t("shell.new")}</DrawerTitle>
        </DrawerHeader>
        <div className="flex flex-col gap-1 p-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              className={DRAWER_ROW}
              onClick={() => {
                onOpenChange(false)
                void runFileAction(action, ctx)
              }}
            >
              <DrawerRowContent
                icon={action.icon}
                label={fileActionLabel(action, ctx, t)}
              />
            </button>
          ))}
        </div>
      </DrawerContent>
    </Drawer>
  )
}

function MoreDrawer({
  open,
  onOpenChange,
  pathname,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  pathname: string
}) {
  const t = useT()
  const flags = useFeatureFlags()
  const items = ALL_ITEMS.filter(
    (item) => !TAB_IDS.includes(item.id as (typeof TAB_IDS)[number])
  ).filter((item) => !item.flag || flags[item.flag])
  return (
    <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{t("shell.more")}</DrawerTitle>
        </DrawerHeader>
        <div className="flex flex-col gap-1 p-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
          {items.map((item) => (
            <Link
              key={item.id}
              {...navLink(item.id)}
              onClick={() => onOpenChange(false)}
              className={cn(
                DRAWER_ROW,
                isNavItemActive(item, pathname) && "bg-muted"
              )}
            >
              <DrawerRowContent icon={item.icon} label={t(item.label)} />
            </Link>
          ))}
          <Link
            to="/settings/{-$section}"
            params={{ section: undefined }}
            onClick={() => onOpenChange(false)}
            className={cn(
              DRAWER_ROW,
              pathname.startsWith("/settings") && "bg-muted"
            )}
          >
            <DrawerRowContent icon={SettingsIcon} label={t("shell.settings")} />
          </Link>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
