import { Link } from "@tanstack/react-router"
import {
  ChevronsUpDownIcon,
  LanguagesIcon,
  LogOutIcon,
  PaletteIcon,
  SettingsIcon,
} from "lucide-react"

import { useTheme } from "@/components/theme-provider"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SidebarMenuButton } from "@/components/ui/sidebar"
import { useSession, useSignOut } from "@/features/auth"
import { useT } from "@/lib/i18n"
import {
  usePrefs,
  type LanguagePreference,
  type ThemePreference,
} from "@/lib/prefs"
import { cn } from "@/lib/utils"

function initials(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return "D"
  const parts = trimmed.split(/[\s._-]+/).filter(Boolean)
  const letters =
    parts.length > 1 ? parts[0][0] + parts[1][0] : trimmed.slice(0, 2)
  return letters.toUpperCase()
}

export function UserAvatar({
  name,
  className,
}: {
  name: string
  className?: string
}) {
  return (
    <Avatar className={cn("size-8 rounded-full", className)}>
      <AvatarFallback className="rounded-full bg-[linear-gradient(135deg,oklch(0.78_0.15_62),oklch(0.62_0.2_38))] text-[0.6875rem] font-semibold tracking-wide text-white">
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  )
}

/**
 * Account menu: identity, appearance, language, settings, sign out.
 * `sidebar` renders a full-width row for the sidebar footer; `compact` an avatar button.
 */
export function AccountMenu({ variant }: { variant: "sidebar" | "compact" }) {
  const t = useT()
  const { data: me } = useSession()
  const signOut = useSignOut()
  const { theme, setTheme } = useTheme()
  const language = usePrefs((state) => state.language)
  const setLanguage = usePrefs((state) => state.setLanguage)
  const username = me?.username ?? ""

  const trigger =
    variant === "sidebar" ? (
      <SidebarMenuButton
        size="lg"
        className="data-popup-open:bg-sidebar-accent"
      >
        <UserAvatar name={username} />
        <span className="grid min-w-0 flex-1 text-left leading-tight">
          <span className="truncate text-sm font-medium">{username}</span>
          <span className="truncate text-xs text-muted-foreground">
            {t("shell.owner")}
          </span>
        </span>
        <ChevronsUpDownIcon className="ml-auto size-4 text-muted-foreground" />
      </SidebarMenuButton>
    ) : (
      <Button
        variant="ghost"
        size="icon-sm"
        className="rounded-full"
        aria-label={t("shell.account")}
      >
        <UserAvatar name={username} className="size-7" />
      </Button>
    )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent
        side={variant === "sidebar" ? "right" : "bottom"}
        align="end"
        sideOffset={variant === "sidebar" ? 8 : 6}
        className="w-64"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-3 px-2 py-2">
            <UserAvatar name={username} className="size-9" />
            <span className="grid min-w-0 leading-tight">
              <span className="truncate text-sm font-semibold text-foreground">
                {username}
              </span>
              <span className="truncate text-xs font-normal text-muted-foreground">
                {t("shell.owner")}
              </span>
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <PaletteIcon />
            {t("shell.appearance")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-44">
            <DropdownMenuRadioGroup
              value={theme}
              onValueChange={(value) => setTheme(value as ThemePreference)}
            >
              <DropdownMenuRadioItem value="system">
                {t("shell.themeSystem")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light">
                {t("shell.themeLight")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">
                {t("shell.themeDark")}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <LanguagesIcon />
            {t("shell.language")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-44">
            <DropdownMenuRadioGroup
              value={language}
              onValueChange={(value) =>
                setLanguage(value as LanguagePreference)
              }
            >
              <DropdownMenuRadioItem value="system">
                {t("shell.languageSystem")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="zh">
                {t("shell.languageZh")}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="en">
                {t("shell.languageEn")}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem
          render={
            <Link to="/settings/{-$section}" params={{ section: undefined }} />
          }
        >
          <SettingsIcon />
          {t("shell.settings")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => signOut.mutate()}
        >
          <LogOutIcon />
          {t("shell.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
