import { useRouterState } from "@tanstack/react-router"

/** Folder key of the files route (`/files/a/b` → `a/b`), or "" anywhere else. */
export function folderFromPathname(pathname: string): string {
  if (pathname !== "/files" && !pathname.startsWith("/files/")) return ""
  return pathname
    .slice("/files".length)
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })
    .join("/")
}

/** Where "New" / "Upload" act from the shell: the folder on screen, else the root. */
export function useCurrentFolder(): string {
  return useRouterState({
    select: (state) => folderFromPathname(state.location.pathname),
  })
}
