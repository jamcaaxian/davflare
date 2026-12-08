import { afterEach, describe, expect, it, vi } from "vitest"
import type { McpTool } from "@shared/api"

import "@/app/i18n"

import { configureApi, sessionEvents } from "@/lib/api"
import { translate } from "@/lib/i18n"
import { routeFetch } from "@/test/render-providers"

import {
  buildCurl,
  connectMcp,
  interpretToolResponse,
  mcpExchange,
  rpcRequest,
  runTool,
} from "./mcp-client"
import {
  fieldsOf,
  fieldText,
  formatDefault,
  initialArgs,
  parseArgsText,
  setFieldValue,
} from "./schema-form"
import { groupTools, toolBadges, toolTitle } from "./tool-meta"

afterEach(() => vi.unstubAllGlobals())

const hints = (
  readOnly: boolean,
  destructive: boolean,
  idempotent: boolean,
  openWorld: boolean
) => ({
  readOnlyHint: readOnly,
  destructiveHint: destructive,
  idempotentHint: idempotent,
  openWorldHint: openWorld,
})

const UPLOAD: McpTool = {
  name: "upload",
  title: "Upload file",
  description: "Upload a file.",
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string", default: "", description: "Target folder" },
      name: { type: "string" },
      content: { type: "string" },
      encoding: { type: "string", enum: ["utf8", "base64"], default: "utf8" },
      overwrite: { type: "boolean" },
    },
    required: ["name", "content"],
  },
  annotations: hints(false, true, false, false),
}

const TRASH_RESTORE: McpTool = {
  name: "trash_restore",
  title: "Restore",
  description: "Restore",
  inputSchema: {
    type: "object",
    properties: { trashKeys: { type: "array", items: { type: "string" } } },
  },
  annotations: hints(false, false, true, false),
}

const PUSH: McpTool = {
  name: "push",
  title: "Push",
  description: "Push",
  inputSchema: {
    type: "object",
    properties: {
      limit: { type: "number", minimum: 1, maximum: 10 },
      files: { type: "array", items: { type: "object" } },
    },
    required: ["files"],
  },
  annotations: hints(false, true, true, false),
}

describe("schema form", () => {
  it("derives fields from the input schema", () => {
    const fields = fieldsOf(UPLOAD)
    expect(
      fields.map((field) => [field.name, field.kind, field.required])
    ).toEqual([
      ["path", "text", false],
      ["name", "text", true],
      ["content", "multiline", true],
      ["encoding", "enum", false],
      ["overwrite", "boolean", false],
    ])
    expect(fields[0]).toMatchObject({ mono: true, defaultValue: "" })
    expect(fields[2]!.acceptsFile).toBe(true)
    expect(fieldsOf(TRASH_RESTORE)[0]!.kind).toBe("lines")
    expect(fieldsOf(PUSH).map((field) => field.kind)).toEqual([
      "number",
      "json",
    ])
  })

  it("starts with the required fields and edits args immutably", () => {
    expect(initialArgs(UPLOAD)).toEqual({ name: "", content: "" })
    expect(initialArgs(PUSH)).toEqual({ files: [] })
    const [path, , , encoding, overwrite] = fieldsOf(UPLOAD)
    const base = { name: "a.txt", content: "x" }
    const withPath = setFieldValue(base, path!, "docs")
    expect(withPath).toEqual({ name: "a.txt", content: "x", path: "docs" })
    expect(base).toEqual({ name: "a.txt", content: "x" })
    expect(setFieldValue(withPath, path!, "")).toEqual(base)
    expect(setFieldValue(base, encoding!, "base64")).toMatchObject({
      encoding: "base64",
    })
    expect(setFieldValue(base, overwrite!, true)).toMatchObject({
      overwrite: true,
    })

    const [limit] = fieldsOf(PUSH)
    expect(setFieldValue({}, limit!, "5")).toEqual({ limit: 5 })
    expect(setFieldValue({ limit: 5 }, limit!, "")).toEqual({})

    const [keys] = fieldsOf(TRASH_RESTORE)
    const restored = setFieldValue({}, keys!, " a \n\n b ")
    expect(restored).toEqual({ trashKeys: ["a", "b"] })
    expect(fieldText(restored, keys!)).toBe("a\nb")
    expect(setFieldValue(restored, keys!, "")).toEqual({})
  })

  it("parses the JSON editor and formats defaults", () => {
    expect(parseArgsText("")).toEqual({ ok: true, value: {} })
    expect(parseArgsText('{"path":"x"}')).toEqual({
      ok: true,
      value: { path: "x" },
    })
    expect(parseArgsText("{oops")).toEqual({ ok: false, error: "invalid" })
    expect(parseArgsText("[1]")).toEqual({ ok: false, error: "not_object" })
    expect(formatDefault("")).toBe('""')
    expect(formatDefault(true)).toBe("true")
  })
})

describe("tool meta", () => {
  it("badges by annotations", () => {
    expect(toolBadges(hints(true, false, true, false))).toEqual(["readOnly"])
    expect(toolBadges(hints(false, true, true, true))).toEqual([
      "destructive",
      "idempotent",
      "openWorld",
    ])
    expect(toolBadges(hints(false, false, false, false), true)).toEqual([
      "writes",
    ])
    // Missing annotations take the spec defaults (destructive, open world).
    expect(toolBadges(undefined)).toEqual(["destructive", "openWorld"])
  })

  it("groups and filters tools, with localised titles", () => {
    const t = (key: Parameters<typeof translate>[0]) => translate(key)
    const sections = groupTools([UPLOAD, TRASH_RESTORE, PUSH], "", t)
    expect(
      sections.map((section) => [
        section.group,
        section.tools.map((tool) => tool.name),
      ])
    ).toEqual([
      ["transfer", ["upload"]],
      ["sharing", ["trash_restore"]],
      ["agents", ["push"]],
    ])
    expect(
      groupTools([UPLOAD, PUSH], "PUS", t).flatMap((section) =>
        section.tools.map((tool) => tool.name)
      )
    ).toEqual(["push"])
    expect(toolTitle(UPLOAD, t)).toBe(translate("playground.tool_upload"))
    expect(toolTitle({ name: "custom", title: "Custom thing" }, t)).toBe(
      "Custom thing"
    )
  })
})

function rpcReply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

describe("mcp client", () => {
  it("uses the session cookie, or a bearer token without cookies", async () => {
    const fetchMock = routeFetch({
      "POST /mcp": { json: { jsonrpc: "2.0", id: 1, result: {} } },
    })
    await mcpExchange({ kind: "session" }, rpcRequest("ping"), {
      protocolVersion: "2025-06-18",
    })
    await mcpExchange({ kind: "token", token: " fd_abc " }, rpcRequest("ping"))
    const [session, token] = fetchMock.mock.mock.calls.map(
      (call) => call[1] as RequestInit
    )
    const sessionHeaders = new Headers(session!.headers)
    expect(session!.credentials).toBe("same-origin")
    expect(sessionHeaders.get("Authorization")).toBeNull()
    expect(sessionHeaders.get("MCP-Protocol-Version")).toBe("2025-06-18")
    expect(sessionHeaders.get("Accept")).toBe(
      "application/json, text/event-stream"
    )
    expect(token!.credentials).toBe("omit")
    expect(new Headers(token!.headers).get("Authorization")).toBe(
      "Bearer fd_abc"
    )
  })

  it("signs the session in with the embed's Authorization (no cookie there)", async () => {
    const fetchMock = routeFetch({
      "POST /mcp": { json: { jsonrpc: "2.0", id: 1, result: {} } },
    })
    configureApi({
      mode: "embed",
      baseUrl: "https://drive.example.com",
      headers: () => ({ Authorization: "Basic abc" }),
    })
    try {
      await mcpExchange({ kind: "session" }, rpcRequest("ping"))
      await mcpExchange({ kind: "token", token: "fd_x" }, rpcRequest("ping"))
    } finally {
      configureApi({ mode: "web", baseUrl: "", headers: () => ({}) })
    }
    const [session, token] = fetchMock.mock.mock.calls.map(
      (call) => call[1] as RequestInit
    )
    expect(session!.credentials).toBe("omit")
    expect(new Headers(session!.headers).get("Authorization")).toBe("Basic abc")
    expect(new Headers(token!.headers).get("Authorization")).toBe("Bearer fd_x")
  })

  it("connects with initialize → notifications/initialized → tools/list", async () => {
    const fetchMock = routeFetch({
      "POST /mcp": (call) => {
        const body = call.body as { method: string; id?: number }
        if (body.method === "initialize") {
          return rpcReply({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              protocolVersion: "2025-11-25",
              capabilities: { tools: {} },
              serverInfo: { name: "davflare", version: "2.0.0" },
            },
          })
        }
        if (body.method === "notifications/initialized")
          return new Response(null, { status: 202 })
        return rpcReply({
          jsonrpc: "2.0",
          id: body.id,
          result: { tools: [UPLOAD] },
        })
      },
    })
    const connection = await connectMcp({ kind: "session" })
    expect(connection).toMatchObject({
      protocolVersion: "2025-11-25",
      tools: [UPLOAD],
    })
    const calls = fetchMock.find("POST", "/mcp")
    expect(
      calls.map((call) => (call.body as { method: string }).method)
    ).toEqual(["initialize", "notifications/initialized", "tools/list"])
    expect(calls[1]!.body).not.toHaveProperty("id")
    expect(calls[2]!.headers.get("MCP-Protocol-Version")).toBe("2025-11-25")
  })

  it("reports HTTP failures with the server's message and expires dead sessions", async () => {
    const expired = vi.fn()
    const off = sessionEvents.onExpired(expired)
    routeFetch({
      "POST /mcp": {
        status: 401,
        json: { error: { code: "unauthorized", message: "Unauthorized" } },
      },
    })
    await expect(connectMcp({ kind: "session" })).rejects.toMatchObject({
      status: 401,
      message: "Unauthorized",
    })
    expect(expired).toHaveBeenCalledTimes(1)

    routeFetch({
      "POST /mcp": new Response("无效的 API 密钥", { status: 401 }),
    })
    const record = await runTool({ kind: "token", token: "fd_bad" }, "list", {})
    expect(record.outcome).toEqual({
      kind: "http-error",
      status: 401,
      message: "无效的 API 密钥",
    })
    expect(expired).toHaveBeenCalledTimes(1)
    off()
  })

  it("interprets tool results", () => {
    expect(
      interpretToolResponse({
        jsonrpc: "2.0",
        id: 1,
        result: { content: [{ type: "text", text: '{"items":[]}' }] },
      })
    ).toEqual({ kind: "ok", text: '{"items":[]}', json: { items: [] } })
    expect(
      interpretToolResponse({
        jsonrpc: "2.0",
        id: 1,
        result: {
          content: [{ type: "text", text: "文件不存在" }],
          isError: true,
        },
      })
    ).toEqual({ kind: "tool-error", text: "文件不存在" })
    expect(
      interpretToolResponse({
        jsonrpc: "2.0",
        id: 1,
        error: { code: -32602, message: "Invalid params", data: "x" },
      })
    ).toEqual({
      kind: "rpc-error",
      code: -32602,
      message: "Invalid params",
      data: "x",
    })
  })

  it("builds a curl that never embeds the token and survives quotes", () => {
    const curl = buildCurl(
      "https://drive.test/mcp",
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "upload", arguments: { content: "it's" } },
      },
      "2025-11-25"
    )
    expect(curl).toContain("curl -sS -X POST 'https://drive.test/mcp'")
    expect(curl).toContain('-H "Authorization: Bearer $DAVFLARE_API_KEY"')
    expect(curl).toContain("-H 'MCP-Protocol-Version: 2025-11-25'")
    expect(curl).toContain(
      `-d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"upload","arguments":{"content":"it'\\''s"}}}'`
    )
    expect(curl).not.toMatch(/fd_/)
  })
})
