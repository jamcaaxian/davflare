import * as React from "react"
import { useRouter } from "@tanstack/react-router"

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command"
import { Kbd } from "@/components/ui/kbd"
import {
  commandLabel,
  useCommandGroups,
  useCommandPalette,
  useCommandProviders,
  useCommands,
  type CommandContext,
  type CommandProvider,
  type CommandResult,
} from "@/lib/commands"
import { useT } from "@/lib/i18n"

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    !!target.closest("input, textarea, select, [contenteditable='true']")
  )
}

/** ⌘K / Ctrl+K anywhere, "/" when not typing. No open/close animation: it is used constantly. */
function useGlobalShortcut() {
  const toggle = useCommandPalette((state) => state.toggle)
  const setOpen = useCommandPalette((state) => state.setOpen)
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        toggle()
      } else if (
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !isTypingTarget(event.target)
      ) {
        event.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [toggle, setOpen])
}

/** Queries async providers (file search…) with debounce + cancellation; results are per query. */
function useProviderResults(
  providers: readonly CommandProvider[],
  query: string
) {
  const trimmed = query.trim()
  const active = React.useMemo(
    () =>
      providers.filter(
        (provider) => trimmed.length >= (provider.minQuery ?? 2)
      ),
    [providers, trimmed]
  )
  const [state, setState] = React.useState<{
    query: string
    results: Record<string, CommandResult[]>
  }>({
    query: "",
    results: {},
  })

  React.useEffect(() => {
    if (active.length === 0) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void Promise.all(
        active.map(async (provider) => {
          try {
            return [
              provider.id,
              await provider.search(trimmed, { signal: controller.signal }),
            ] as const
          } catch {
            return [provider.id, [] as CommandResult[]] as const
          }
        })
      ).then((entries) => {
        if (!controller.signal.aborted)
          setState({ query: trimmed, results: Object.fromEntries(entries) })
      })
    }, 160)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [active, trimmed])

  const fresh = active.length > 0 && state.query === trimmed
  return {
    results: fresh ? state.results : {},
    loading: active.length > 0 && !fresh,
  }
}

export function CommandPalette() {
  const t = useT()
  const open = useCommandPalette((state) => state.open)
  const setOpen = useCommandPalette((state) => state.setOpen)
  useGlobalShortcut()

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title={t("shell.search")}
      description={t("shell.searchHint")}
      className="sm:max-w-[38rem] data-open:animate-none data-closed:animate-none"
    >
      <PaletteBody />
    </CommandDialog>
  )
}

/** Lives inside the dialog popup, so its query resets every time the palette closes. */
function PaletteBody() {
  const t = useT()
  const router = useRouter()
  const setOpen = useCommandPalette((state) => state.setOpen)
  const groups = useCommandGroups()
  const commands = useCommands()
  const providers = useCommandProviders()
  const [query, setQuery] = React.useState("")
  const { results, loading } = useProviderResults(providers, query)

  const ctx = React.useMemo<CommandContext>(
    () => ({
      navigate: (to) => void router.navigate({ href: to }),
      close: () => setOpen(false),
      t,
    }),
    [router, setOpen, t]
  )

  const run = (action: (ctx: CommandContext) => void | Promise<void>) => {
    setOpen(false)
    void Promise.resolve(action(ctx)).catch((error) => {
      if (import.meta.env.DEV) console.error(error)
    })
  }

  const sortedGroups = [...groups].sort((a, b) => a.order - b.order)
  const visible = commands.filter((command) => !command.when || command.when())

  return (
    <Command loop className="bg-transparent">
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder={t("shell.searchPlaceholder")}
        className="h-10"
      />
      <CommandList className="max-h-[min(28rem,62vh)] p-1">
        <CommandEmpty>
          {loading ? t("shell.commandSearching") : t("shell.commandEmpty")}
        </CommandEmpty>

        {providers.map((provider) => {
          const items = results[provider.id] ?? []
          const group = groups.find(
            (candidate) => candidate.id === provider.group
          )
          if (items.length === 0) return null
          return (
            <CommandGroup
              key={provider.id}
              heading={group ? t(group.label) : undefined}
              forceMount
            >
              {items.map((result) => {
                const Icon = result.icon
                return (
                  <CommandItem
                    key={result.id}
                    value={`${provider.id}:${result.id}`}
                    forceMount
                    onSelect={() => run(result.run)}
                  >
                    {Icon ? <Icon /> : null}
                    <span className="min-w-0 flex-1 truncate">
                      {result.labelContent ?? result.label}
                    </span>
                    {result.description ? (
                      <span className="ml-auto truncate pl-3 text-xs text-muted-foreground">
                        {result.description}
                      </span>
                    ) : null}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          )
        })}

        {sortedGroups.map((group) => {
          const items = visible.filter((command) => command.group === group.id)
          if (items.length === 0) return null
          return (
            <CommandGroup key={group.id} heading={t(group.label)}>
              {items.map((command) => {
                const Icon = command.icon
                const label = commandLabel(command, t)
                return (
                  <CommandItem
                    key={command.id}
                    value={`${label} ${command.id}`}
                    keywords={
                      command.keywords ? [...command.keywords] : undefined
                    }
                    onSelect={() => run(command.run)}
                  >
                    {Icon ? <Icon /> : null}
                    <span className="truncate">{label}</span>
                    {command.shortcut ? (
                      <CommandShortcut>{command.shortcut}</CommandShortcut>
                    ) : null}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          )
        })}
      </CommandList>
      <div className="hidden items-center gap-4 border-t border-border/60 px-4 py-2.5 text-xs text-muted-foreground sm:flex">
        <span className="flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          {t("shell.paletteNavigate")}
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>↵</Kbd>
          {t("shell.paletteRun")}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <Kbd>esc</Kbd>
          {t("shell.paletteClose")}
        </span>
      </div>
    </Command>
  )
}
