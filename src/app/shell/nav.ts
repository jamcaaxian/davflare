import { linkOptions } from "@tanstack/react-router"
import {
  ClockIcon,
  FolderClosedIcon,
  GlobeIcon,
  ImagesIcon,
  ImageUpIcon,
  InboxIcon,
  Link2Icon,
  Trash2Icon,
} from "lucide-react"
import type * as React from "react"
import type { FeatureFlagName } from "@shared/api"

import type { MessageKey } from "@/lib/i18n"

export type NavId =
  | "files"
  | "photos"
  | "recent"
  | "shares"
  | "requests"
  | "images"
  | "sites"
  | "trash"

/** Typed router link per destination (spread into `<Link {...navLink(id)} />`). */
export function navLink(id: NavId) {
  switch (id) {
    case "files":
      return linkOptions({ to: "/files/$", params: { _splat: "" } })
    case "photos":
      return linkOptions({ to: "/photos" })
    case "recent":
      return linkOptions({ to: "/recent" })
    case "shares":
      return linkOptions({ to: "/shares" })
    case "requests":
      return linkOptions({ to: "/requests" })
    case "images":
      return linkOptions({ to: "/images" })
    case "sites":
      return linkOptions({ to: "/sites" })
    case "trash":
      return linkOptions({ to: "/trash" })
  }
}

export interface NavItem {
  id: NavId
  label: MessageKey
  icon: React.ComponentType<{ className?: string }>
  /** Pathname prefix that marks this item active (also the palette target). */
  path: string
  /** Hidden when this owner switch is off. */
  flag?: FeatureFlagName
}

export interface NavSection {
  id: string
  label?: MessageKey
  items: NavItem[]
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "library",
    label: "shell.library",
    items: [
      {
        id: "files",
        label: "shell.files",
        icon: FolderClosedIcon,
        path: "/files",
      },
      {
        id: "photos",
        label: "shell.photos",
        icon: ImagesIcon,
        path: "/photos",
      },
      { id: "recent", label: "shell.recent", icon: ClockIcon, path: "/recent" },
    ],
  },
  {
    id: "sharing",
    label: "shell.sharing",
    items: [
      { id: "shares", label: "shell.shares", icon: Link2Icon, path: "/shares" },
      {
        id: "requests",
        label: "shell.requests",
        icon: InboxIcon,
        path: "/requests",
      },
      {
        id: "images",
        label: "shell.images",
        icon: ImageUpIcon,
        path: "/images",
        flag: "imageHost",
      },
    ],
  },
  {
    id: "publish",
    label: "shell.publish",
    items: [
      {
        id: "sites",
        label: "shell.sites",
        icon: GlobeIcon,
        path: "/sites",
        flag: "sites",
      },
    ],
  },
  {
    id: "system",
    items: [
      { id: "trash", label: "shell.trash", icon: Trash2Icon, path: "/trash" },
    ],
  },
]

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  return pathname === item.path || pathname.startsWith(`${item.path}/`)
}
