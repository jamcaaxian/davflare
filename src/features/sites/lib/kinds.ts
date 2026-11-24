import {
  BookOpenIcon,
  CompassIcon,
  FolderTreeIcon,
  GlobeIcon,
  ImagesIcon,
  LibraryBigIcon,
  PackageIcon,
  PodcastIcon,
} from "lucide-react"
import type * as React from "react"
import type { SiteKind } from "@shared/api"

import type { MessageKey } from "@/lib/i18n"

/** Everything the publish dialog can make; `site` is a plain folder publish ("static"). */
export type PublishKind =
  | "site"
  | "album"
  | "dir"
  | "docs"
  | "podcast"
  | "downloads"
  | "bookshelf"
  | "nav"

export const PUBLISH_KINDS: readonly PublishKind[] = [
  "site",
  "album",
  "dir",
  "docs",
  "podcast",
  "downloads",
  "bookshelf",
  "nav",
]

export const SITE_KINDS: readonly SiteKind[] = [
  "static",
  "album",
  "dir",
  "docs",
  "podcast",
  "downloads",
  "bookshelf",
  "nav",
]

export function siteKindOf(kind: PublishKind): SiteKind {
  return kind === "site" ? "static" : kind
}

export function publishKindOf(kind: SiteKind): PublishKind {
  return kind === "static" ? "site" : kind
}

interface KindMeta {
  icon: React.ComponentType<{ className?: string }>
  /** Short name ("Album"). */
  label: MessageKey
  /** What publishing as this kind does, one line. */
  blurb: MessageKey
  /** Menu / dialog verb ("Publish as album"). */
  action: MessageKey
  /** Tinted tile (literal class names so Tailwind can see them). */
  tile: string
}

export const KIND_META: Record<SiteKind, KindMeta> = {
  static: {
    icon: GlobeIcon,
    label: "sites.kindStatic",
    blurb: "sites.blurbStatic",
    action: "sites.publishAsSite",
    tile: "bg-kind-code/10 text-kind-code",
  },
  album: {
    icon: ImagesIcon,
    label: "sites.kindAlbum",
    blurb: "sites.blurbAlbum",
    action: "sites.publishAsAlbum",
    tile: "bg-kind-image/10 text-kind-image",
  },
  dir: {
    icon: FolderTreeIcon,
    label: "sites.kindDir",
    blurb: "sites.blurbDir",
    action: "sites.publishAsDir",
    tile: "bg-kind-folder/10 text-kind-folder",
  },
  docs: {
    icon: BookOpenIcon,
    label: "sites.kindDocs",
    blurb: "sites.blurbDocs",
    action: "sites.publishAsDocs",
    tile: "bg-kind-doc/10 text-kind-doc",
  },
  podcast: {
    icon: PodcastIcon,
    label: "sites.kindPodcast",
    blurb: "sites.blurbPodcast",
    action: "sites.publishAsPodcast",
    tile: "bg-kind-audio/10 text-kind-audio",
  },
  downloads: {
    icon: PackageIcon,
    label: "sites.kindDownloads",
    blurb: "sites.blurbDownloads",
    action: "sites.publishAsDownloads",
    tile: "bg-kind-archive/10 text-kind-archive",
  },
  bookshelf: {
    icon: LibraryBigIcon,
    label: "sites.kindBookshelf",
    blurb: "sites.blurbBookshelf",
    action: "sites.publishAsBookshelf",
    tile: "bg-kind-pdf/10 text-kind-pdf",
  },
  nav: {
    icon: CompassIcon,
    label: "sites.kindNav",
    blurb: "sites.blurbNav",
    action: "sites.publishAsNav",
    tile: "bg-kind-sheet/10 text-kind-sheet",
  },
}

export function kindMeta(kind: SiteKind | undefined | null): KindMeta {
  return KIND_META[kind ?? "static"] ?? KIND_META.static
}
