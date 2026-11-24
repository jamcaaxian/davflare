import * as React from "react"
import { Link, useRouterState } from "@tanstack/react-router"
import { SettingsIcon } from "lucide-react"

import { LogoMark } from "@/components/logo"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import { QuickAccessNav } from "@/features/files"
import { useFeatureFlags } from "@/lib/config"
import { useT } from "@/lib/i18n"

import { AccountMenu } from "./AccountMenu"
import { isNavItemActive, NAV_SECTIONS, navLink } from "./nav"
import { NewMenu } from "./NewMenu"
import { StorageMeter } from "./StorageMeter"

const ACTIVE_ICON = "data-active:[&>svg]:text-brand-strong"

export function AppSidebar() {
  const t = useT()
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const flags = useFeatureFlags()
  const { isMobile, setOpenMobile } = useSidebar()
  const closeOnMobile = () => {
    if (isMobile) setOpenMobile(false)
  }

  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader className="gap-3 pt-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              className="h-11 gap-2.5 hover:bg-transparent active:bg-transparent"
              render={
                <Link
                  to="/files/$"
                  params={{ _splat: "" }}
                  onClick={closeOnMobile}
                />
              }
            >
              <LogoMark className="size-7 drop-shadow-[0_2px_4px_oklch(0.55_0.16_45/0.3)]" />
              <span className="text-[0.9375rem] font-semibold tracking-tight">
                {t("shell.appName")}
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <NewMenu />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {NAV_SECTIONS.map((section) => {
          const items = section.items.filter(
            (item) => !item.flag || flags[item.flag]
          )
          if (items.length === 0) return null
          return (
            <React.Fragment key={section.id}>
              <SidebarGroup className="py-1.5">
                {section.label ? (
                  <SidebarGroupLabel>{t(section.label)}</SidebarGroupLabel>
                ) : null}
                <SidebarMenu>
                  {items.map((item) => {
                    const Icon = item.icon
                    const label = t(item.label)
                    return (
                      <SidebarMenuItem key={item.id}>
                        <SidebarMenuButton
                          isActive={isNavItemActive(item, pathname)}
                          tooltip={label}
                          className={ACTIVE_ICON}
                          render={
                            <Link
                              {...navLink(item.id)}
                              onClick={closeOnMobile}
                            />
                          }
                        >
                          <Icon />
                          <span>{label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    )
                  })}
                </SidebarMenu>
              </SidebarGroup>
              {section.id === "library" ? <QuickAccessNav /> : null}
            </React.Fragment>
          )
        })}
      </SidebarContent>

      <SidebarFooter className="gap-1 pb-3">
        <StorageMeter />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname.startsWith("/settings")}
              tooltip={t("shell.settings")}
              className={ACTIVE_ICON}
              render={
                <Link
                  to="/settings/{-$section}"
                  params={{ section: undefined }}
                  onClick={closeOnMobile}
                />
              }
            >
              <SettingsIcon />
              <span>{t("shell.settings")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <AccountMenu variant="sidebar" />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
