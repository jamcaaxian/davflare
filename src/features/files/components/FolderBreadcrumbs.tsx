import { Link } from "@tanstack/react-router"
import { ChevronLeftIcon } from "lucide-react"

import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button, buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useT } from "@/lib/i18n"
import { folderCrumbs, type FolderCrumb } from "@/lib/paths"

import { FolderGlyph } from "./FileIcon"

/** Collapse the middle of deep paths: root › … › parent › current. */
const MAX_VISIBLE = 4

/**
 * Folder trail for the top bar. Desktop shows the path (collapsed when deep);
 * phones show a back button to the parent plus the current folder name.
 * TODO(wave2:files): sibling-folder dropdown on each crumb, drop targets for moves.
 */
export function FolderBreadcrumbs({ folder }: { folder: string }) {
  const t = useT()
  const crumbs = folderCrumbs(folder, t("files.root"))
  const current = crumbs[crumbs.length - 1]
  const parent = crumbs.length > 1 ? crumbs[crumbs.length - 2] : null

  const collapsed = crumbs.length > MAX_VISIBLE
  const head = collapsed ? crumbs.slice(0, 1) : crumbs.slice(0, -1)
  const hidden = collapsed ? crumbs.slice(1, -2) : []
  const tail = collapsed ? crumbs.slice(-2, -1) : []

  return (
    <>
      <div className="flex min-w-0 items-center gap-1 md:hidden">
        {parent ? (
          <Link
            to="/files/$"
            params={{ _splat: parent.key }}
            aria-label={parent.name}
            className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "-ml-1 shrink-0")}
          >
            <ChevronLeftIcon />
          </Link>
        ) : null}
        <span className="truncate text-[0.9375rem] font-semibold tracking-tight">{current.name}</span>
      </div>

      <Breadcrumb className="hidden min-w-0 md:block">
        <BreadcrumbList className="flex-nowrap">
          {head.map((crumb) => (
            <Crumb key={crumb.key} crumb={crumb} />
          ))}
          {collapsed ? (
            <>
              <BreadcrumbItem>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={<Button variant="ghost" size="icon-sm" className="size-7" aria-label={t("common.more")} />}
                  >
                    <BreadcrumbEllipsis className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-auto max-w-80">
                    {hidden.map((crumb) => (
                      <DropdownMenuItem
                        key={crumb.key}
                        render={<Link to="/files/$" params={{ _splat: crumb.key }} />}
                      >
                        <FolderGlyph className="size-4" />
                        <span className="truncate">{crumb.name}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
            </>
          ) : null}
          {tail.map((crumb) => (
            <Crumb key={crumb.key} crumb={crumb} />
          ))}
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbPage className="truncate font-semibold tracking-tight">{current.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
    </>
  )
}

function Crumb({ crumb }: { crumb: FolderCrumb }) {
  return (
    <>
      <BreadcrumbItem className="min-w-0">
        <BreadcrumbLink
          className="max-w-48 truncate rounded-md font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          render={<Link to="/files/$" params={{ _splat: crumb.key }} />}
        >
          {crumb.name}
        </BreadcrumbLink>
      </BreadcrumbItem>
      <BreadcrumbSeparator />
    </>
  )
}
