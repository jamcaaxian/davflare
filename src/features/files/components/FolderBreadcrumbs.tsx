import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"

import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
} from "@/components/ui/breadcrumb"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button, buttonVariants } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { useLocale, useT } from "@/lib/i18n"
import { folderCrumbs, type FolderCrumb } from "@/lib/paths"

import { useDropTarget } from "../hooks/use-drop-target"
import { sortItems } from "../sort"
import { folderTreeQueryOptions } from "./dialogs/FolderPickerDialog"
import { FolderGlyph } from "./FileIcon"

/** Collapse the middle of deep paths: root › … › parent › current. */
const MAX_VISIBLE = 4

/**
 * Folder trail for the top bar. Every crumb is a drop target, and every "›" opens the folders inside
 * the crumb before it (jump sideways without going up). Phones show back + the folder name.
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
  const nextOf = (crumb: FolderCrumb) =>
    crumbs[crumbs.indexOf(crumb) + 1]?.key ?? null

  return (
    <>
      <div className="flex min-w-0 items-center gap-1 md:hidden">
        {parent ? (
          <Link
            to="/files/$"
            params={{ _splat: parent.key }}
            aria-label={parent.name}
            className={cn(
              buttonVariants({ variant: "ghost", size: "icon-sm" }),
              "-ml-1 shrink-0"
            )}
          >
            <ChevronLeftIcon />
          </Link>
        ) : null}
        <span className="truncate text-[0.9375rem] font-semibold tracking-tight">
          {current.name}
        </span>
      </div>

      <Breadcrumb className="hidden min-w-0 md:block">
        <BreadcrumbList className="flex-nowrap gap-0.5 sm:gap-0.5">
          {head.map((crumb) => (
            <Crumb
              key={crumb.key}
              crumb={crumb}
              next={collapsed ? null : nextOf(crumb)}
            />
          ))}
          {collapsed ? (
            <>
              <BreadcrumbItem>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="size-7"
                        aria-label={t("common.more")}
                      />
                    }
                  >
                    <BreadcrumbEllipsis className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    className="w-auto max-w-80"
                  >
                    {hidden.map((crumb) => (
                      <DropdownMenuItem
                        key={crumb.key}
                        render={
                          <Link to="/files/$" params={{ _splat: crumb.key }} />
                        }
                      >
                        <FolderGlyph className="size-4" />
                        <span className="truncate">{crumb.name}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </BreadcrumbItem>
              <ChildrenMenu
                folder={hidden[hidden.length - 1]?.key ?? ""}
                name={hidden[hidden.length - 1]?.name ?? ""}
                active={tail[0]?.key ?? null}
              />
            </>
          ) : null}
          {tail.map((crumb) => (
            <Crumb key={crumb.key} crumb={crumb} next={current.key} />
          ))}
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbPage className="truncate pl-1 font-semibold tracking-tight">
              {current.name}
            </BreadcrumbPage>
          </BreadcrumbItem>
          <ChildrenMenu
            folder={current.key}
            name={current.name}
            active={null}
          />
        </BreadcrumbList>
      </Breadcrumb>
    </>
  )
}

function Crumb({ crumb, next }: { crumb: FolderCrumb; next: string | null }) {
  const drop = useDropTarget(crumb.key)
  return (
    <>
      <BreadcrumbItem className="min-w-0" {...drop.handlers}>
        <BreadcrumbLink
          className={cn(
            "max-w-48 truncate rounded-lg px-1 py-0.5 font-medium transition-[background-color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
            drop.active && "bg-brand-soft text-foreground ring-2 ring-brand"
          )}
          render={<Link to="/files/$" params={{ _splat: crumb.key }} />}
        >
          {crumb.name}
        </BreadcrumbLink>
      </BreadcrumbItem>
      <ChildrenMenu folder={crumb.key} name={crumb.name} active={next} />
    </>
  )
}

/** The "›" after a crumb: lists the folders inside it, marking the one on the path. */
function ChildrenMenu({
  folder,
  name,
  active,
}: {
  folder: string
  name: string
  active: string | null
}) {
  const t = useT()
  const locale = useLocale()
  const [open, setOpen] = React.useState(false)
  const query = useQuery({ ...folderTreeQueryOptions(folder), enabled: open })
  const children = React.useMemo(
    () => (query.data ? sortItems(query.data, "name", "asc", locale) : []),
    [query.data, locale]
  )
  return (
    <li role="presentation" className="flex">
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          aria-label={t("files.showSubfolders", { name })}
          className="flex size-6 items-center justify-center rounded-lg text-muted-foreground/70 transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 data-popup-open:bg-muted data-popup-open:text-foreground"
        >
          <ChevronRightIcon
            className={cn(
              "size-3.5 transition-transform duration-150 ease-out-strong",
              open && "rotate-90"
            )}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="max-h-[min(24rem,60svh)] w-auto max-w-80 min-w-52"
        >
          <DropdownMenuLabel className="truncate">
            {t("files.showSubfolders", { name })}
          </DropdownMenuLabel>
          {query.isPending ? (
            <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <Spinner className="size-3.5" />
              {t("files.loadingFolders")}
            </div>
          ) : children.length === 0 ? (
            <div className="px-3 py-2 text-sm text-muted-foreground">
              {t("files.noSubfolders")}
            </div>
          ) : (
            children.map((child) => (
              <DropdownMenuItem
                key={child.key}
                render={<Link to="/files/$" params={{ _splat: child.key }} />}
                className={cn(
                  child.key === active && "bg-accent/60 font-semibold"
                )}
              >
                <FolderGlyph className="size-4" />
                <span className="truncate">{child.name}</span>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}
