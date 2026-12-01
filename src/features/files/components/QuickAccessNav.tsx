import { Link, useRouterState } from "@tanstack/react-router"
import { PinOffIcon } from "lucide-react"

import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { useSession } from "@/features/auth"
import { useT } from "@/lib/i18n"
import { basename } from "@/lib/paths"
import { cn } from "@/lib/utils"

import { useDropTarget } from "../hooks/use-drop-target"
import { folderFromPathname } from "../model/navigation"
import { usePinnedFolders, usePins } from "../model/stores"
import { FolderGlyph } from "./FileIcon"

/** Sidebar "Quick access": pinned folders, each also a drop target for moves and uploads. */
export function QuickAccessNav() {
  const t = useT()
  const user = useSession().data?.username ?? ""
  const pins = usePinnedFolders(user)
  const current = useRouterState({
    select: (state) =>
      state.location.pathname.startsWith("/files")
        ? folderFromPathname(state.location.pathname)
        : null,
  })
  if (pins.length === 0) return null

  return (
    <SidebarGroup className="py-1.5">
      <SidebarGroupLabel>{t("files.quickAccess")}</SidebarGroupLabel>
      <SidebarMenu>
        {pins.map((key) => (
          <PinnedFolder
            key={key}
            folder={key}
            user={user}
            active={current === key}
          />
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}

function PinnedFolder({
  folder,
  user,
  active,
}: {
  folder: string
  user: string
  active: boolean
}) {
  const t = useT()
  const { isMobile, setOpenMobile } = useSidebar()
  const remove = usePins((state) => state.remove)
  const drop = useDropTarget(folder)
  const name = basename(folder)
  return (
    <SidebarMenuItem {...drop.handlers}>
      <SidebarMenuButton
        isActive={active}
        tooltip={name}
        className={cn(drop.active && "bg-brand-soft ring-2 ring-brand/60")}
        render={
          <Link
            to="/files/$"
            params={{ _splat: folder }}
            onClick={() => {
              if (isMobile) setOpenMobile(false)
            }}
          />
        }
      >
        <FolderGlyph />
        <span>{name}</span>
      </SidebarMenuButton>
      <SidebarMenuAction
        showOnHover
        aria-label={t("files.unpin")}
        title={t("files.unpin")}
        onClick={() => remove(user, folder)}
      >
        <PinOffIcon />
      </SidebarMenuAction>
    </SidebarMenuItem>
  )
}
