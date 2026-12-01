import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import type { McpTool } from "@shared/api"

import { useT } from "@/lib/i18n"

import {
  connectMcp,
  McpHttpError,
  runTool,
  type McpAuth,
  type McpConnection,
  type RunRecord,
} from "./mcp-client"
import { initialArgs, type Args } from "./schema-form"

export type AuthMode = "session" | "token"

export type ConnectionState =
  | { status: "idle" }
  | { status: "connecting" }
  | ({ status: "ready" } & McpConnection)
  | { status: "error"; message: string; httpStatus?: number }

const DEFAULT_TOOL = "list"

/**
 * Playground state: who calls (the session, or a pasted token kept in memory only), the
 * connection (initialize + tools/list, a query keyed by a connect counter), the selected tool,
 * per-tool arguments and the last result of each tool.
 */
export function usePlayground() {
  const t = useT()
  const [mode, setModeState] = React.useState<AuthMode>("session")
  const [token, setToken] = React.useState("")
  /** The token the current connection uses (the input may have changed since). */
  const [connectedToken, setConnectedToken] = React.useState("")
  const [tokenMissing, setTokenMissing] = React.useState(false)
  const [generation, setGeneration] = React.useState(0)
  const [selected, setSelected] = React.useState<string | null>(null)
  const [argsByTool, setArgsByTool] = React.useState<Record<string, Args>>({})
  const [runs, setRuns] = React.useState<Record<string, RunRecord>>({})
  const [running, setRunning] = React.useState<string | null>(null)
  const runAbort = React.useRef<AbortController | null>(null)

  const auth: McpAuth = React.useMemo(
    () =>
      mode === "token"
        ? { kind: "token", token: connectedToken }
        : { kind: "session" },
    [connectedToken, mode]
  )
  const enabled = mode === "session" || connectedToken.trim() !== ""

  const query = useQuery({
    queryKey: ["playground", "connection", mode, generation],
    queryFn: ({ signal }) => connectMcp(auth, signal),
    enabled,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  let connection: ConnectionState
  if (!enabled) {
    connection = tokenMissing
      ? { status: "error", message: t("playground.tokenRequired") }
      : { status: "idle" }
  } else if (query.isFetching) {
    connection = { status: "connecting" }
  } else if (query.isError) {
    const error = query.error
    connection = {
      status: "error",
      message:
        error instanceof McpHttpError && error.status === 0
          ? t("playground.networkFailed")
          : error instanceof Error
            ? error.message
            : t("common.unknownError"),
      httpStatus: error instanceof McpHttpError ? error.status : undefined,
    }
  } else if (query.data) {
    connection = { status: "ready", ...query.data }
  } else {
    connection = { status: "idle" }
  }

  const reset = () => {
    runAbort.current?.abort()
    setRunning(null)
    setRuns({})
  }

  const connect = (which: AuthMode = mode) => {
    if (which === "token") {
      if (!token.trim()) {
        setConnectedToken("")
        setTokenMissing(true)
        return
      }
      setTokenMissing(false)
      setConnectedToken(token.trim())
    }
    reset()
    setGeneration((value) => value + 1)
  }

  const setMode = (next: AuthMode) => {
    if (next === mode) return
    reset()
    setTokenMissing(false)
    setConnectedToken("")
    setModeState(next)
  }

  React.useEffect(() => () => runAbort.current?.abort(), [])

  const tools: McpTool[] = connection.status === "ready" ? connection.tools : []
  const tool =
    tools.find((item) => item.name === selected) ??
    tools.find((item) => item.name === DEFAULT_TOOL) ??
    tools[0] ??
    null
  const args = tool ? (argsByTool[tool.name] ?? initialArgs(tool)) : {}

  const setArgs = React.useCallback(
    (name: string, next: Args) =>
      setArgsByTool((current) => ({ ...current, [name]: next })),
    []
  )

  const protocolVersion =
    connection.status === "ready" ? connection.protocolVersion : undefined
  const run = async (name: string, callArgs: Args) => {
    if (!protocolVersion) return
    runAbort.current?.abort()
    const controller = new AbortController()
    runAbort.current = controller
    setRunning(name)
    try {
      const record = await runTool(auth, name, callArgs, {
        protocolVersion,
        signal: controller.signal,
      })
      setRuns((current) => ({ ...current, [name]: record }))
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") throw error
    } finally {
      if (runAbort.current === controller) setRunning(null)
    }
  }

  return {
    mode,
    setMode,
    token,
    setToken,
    connection,
    connect,
    tools,
    tool,
    select: setSelected,
    args,
    setArgs,
    run,
    running,
    lastRun: tool ? runs[tool.name] : undefined,
  }
}

export type Playground = ReturnType<typeof usePlayground>
