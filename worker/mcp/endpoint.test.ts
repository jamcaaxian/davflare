/**
 * `/mcp` transport, JSON-RPC and auth (ported from legacy/src/app/__tests__/mcpEndpoint.test.ts
 * "协议层", plus batches, protocol negotiation, sessions, scopes and feature switches).
 */
import { describe, expect, it } from "vitest"
import {
  MCP_LATEST_PROTOCOL_VERSION,
  MCP_TOOL_NAMES,
  type McpTool,
} from "@shared/api/mcp"
import {
  call,
  createToken,
  login,
  ownerBasic,
  putFile,
  seedLegacyToken,
  useFreshState,
} from "../test/helpers"
import { mcpPost, mcpRpc, mcpTool, mcpToken } from "../test/mcp"

async function setFlags(patch: Record<string, boolean>) {
  const res = await call("/api/config", {
    method: "PATCH",
    json: patch,
    headers: { Authorization: ownerBasic() },
  })
  expect(res.status).toBe(200)
}

const ping = { jsonrpc: "2.0", id: 1, method: "ping" }

describe("/mcp transport", () => {
  useFreshState()

  it("answers OPTIONS with CORS and other methods with 405 + Allow", async () => {
    const options = await call("/mcp", { method: "OPTIONS" })
    expect(options.status).toBe(204)
    expect(options.headers.get("Access-Control-Allow-Origin")).toBe("*")
    expect(options.headers.get("Access-Control-Max-Age")).toBe("86400")
    expect(options.headers.get("Access-Control-Allow-Headers")).toContain(
      "MCP-Protocol-Version"
    )

    for (const method of ["GET", "DELETE", "PUT"]) {
      const res = await call("/mcp", {
        method,
        headers: { "X-Api-Key": await mcpToken() },
      })
      expect(res.status, method).toBe(405)
      expect(res.headers.get("Allow")).toBe("POST, OPTIONS")
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
    }
  })

  it("is 404 (nosniff) while the mcp or the apiKey switch is off — for sessions too", async () => {
    const key = await mcpToken()
    const cookie = await login()
    await setFlags({ mcp: false })
    const off = await mcpPost(ping, { key })
    expect(off.status).toBe(404)
    expect(off.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect((await mcpPost(ping, { cookie })).status).toBe(404)

    await setFlags({ mcp: true, apiKey: false })
    expect((await mcpPost(ping, { key })).status).toBe(404)
    expect((await mcpPost(ping, { cookie })).status).toBe(404)
  })

  it("answers JSON with CORS and no-store; notifications get an empty 202", async () => {
    const key = await mcpToken()
    const res = await mcpPost(ping, { key })
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toContain("application/json")
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(await res.json()).toEqual({ jsonrpc: "2.0", id: 1, result: {} })

    const note = await mcpPost(
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { key }
    )
    expect(note.status).toBe(202)
    expect(await note.text()).toBe("")
    expect(note.headers.get("Access-Control-Allow-Origin")).toBe("*")
    const cancelled = await mcpPost(
      {
        jsonrpc: "2.0",
        method: "notifications/cancelled",
        params: { requestId: 1 },
      },
      { key }
    )
    expect(cancelled.status).toBe(202)
  })
})

describe("/mcp auth", () => {
  useFreshState()

  it("401s without or with a bad key, with the legacy text (JSON when asked) and CORS", async () => {
    const anonymous = await mcpPost(ping)
    expect(anonymous.status).toBe(401)
    expect(anonymous.headers.get("Access-Control-Allow-Origin")).toBe("*")
    expect(anonymous.headers.get("WWW-Authenticate")).toBeNull()
    expect(await anonymous.text()).toBe("缺少 API 密钥")

    const wrong = await mcpPost(ping, { key: "fd_wrong_key_123456" })
    expect(wrong.status).toBe(401)
    expect(await wrong.text()).toBe("无效的 API 密钥")

    const asJson = await mcpPost(ping, {
      key: "fd_wrong_key_123456",
      headers: { Accept: "application/json, text/event-stream" },
    })
    expect(asJson.status).toBe(401)
    expect(await asJson.json()).toEqual({
      error: { code: "unauthorized", message: "无效的 API 密钥" },
    })
  })

  it("accepts Bearer and X-Api-Key tokens with scope mcp, legacy keys, and refuses other scopes", async () => {
    const key = await mcpToken()
    expect((await mcpPost(ping, { key })).status).toBe(200)
    expect(
      (await mcpPost(ping, { headers: { Authorization: `Bearer ${key}` } }))
        .status
    ).toBe(200)

    // Legacy records have no scopes: they mean ["api", "mcp"].
    await seedLegacyToken("fd_legacy_0123456789abcdef")
    expect(
      (await mcpPost(ping, { key: "fd_legacy_0123456789abcdef" })).status
    ).toBe(200)

    const apiOnly = (await createToken({ name: "api", scopes: ["api"] })).key
    const refused = await mcpPost(ping, { key: apiOnly })
    expect(refused.status).toBe(403)
    expect(await refused.text()).toBe("This token is not allowed to use mcp")
  })

  it("rejects expired tokens", async () => {
    await seedLegacyToken("fd_expired_0123456789ab", {
      expiresAt: "2020-01-01T00:00:00.000Z",
    })
    const res = await mcpPost(ping, { key: "fd_expired_0123456789ab" })
    expect(res.status).toBe(401)
    expect(await res.text()).toBe("API 密钥已过期")
  })

  it("lets the owner in with the session cookie (same-origin only) and with Basic", async () => {
    const cookie = await login()
    const list = await mcpRpc(
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      { cookie }
    )
    expect(list.result.tools).toHaveLength(25)

    const crossSite = await mcpPost(ping, {
      cookie,
      headers: { Origin: "https://evil.example" },
    })
    expect(crossSite.status).toBe(403)

    const basic = await mcpPost(ping, {
      headers: { Authorization: ownerBasic() },
    })
    expect(basic.status).toBe(200)
  })

  it("turns the /setup MCP probe green", async () => {
    const res = await call("/api/setup", {
      headers: { Authorization: ownerBasic() },
    })
    const report = (await res.json()) as {
      checks: Array<{ id: string; status: string; detail: string }>
    }
    const mcp = report.checks.find((check) => check.id === "mcp")!
    expect(mcp.status).toBe("green")
  })
})

describe("/mcp JSON-RPC", () => {
  useFreshState()

  it("maps malformed bodies to the standard error codes", async () => {
    const key = await mcpToken()
    const parseError = await mcpRpc("{nope", { key })
    expect(parseError).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    })

    expect((await mcpRpc("42", { key })).error.code).toBe(-32600)
    expect((await mcpRpc("[]", { key })).error).toMatchObject({
      code: -32600,
      message: "Invalid Request",
    })

    const noMethod = await mcpRpc({ jsonrpc: "2.0", id: 7 }, { key })
    expect(noMethod).toMatchObject({ id: 7, error: { code: -32600 } })

    const badId = await mcpRpc(
      { jsonrpc: "2.0", id: { x: 1 }, method: "ping" },
      { key }
    )
    expect(badId).toMatchObject({ id: null, error: { code: -32600 } })

    const unknown = await mcpRpc(
      { jsonrpc: "2.0", id: 9, method: "no/such" },
      { key }
    )
    expect(unknown.error).toEqual({
      code: -32601,
      message: "Method not found",
      data: "no/such",
    })
  })

  it("runs batches in order and answers only the requests", async () => {
    const key = await mcpToken()
    const batch = await mcpRpc(
      [
        {
          jsonrpc: "2.0",
          id: "a",
          method: "tools/call",
          params: { name: "mkdir", arguments: { path: "batch" } },
        },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        {
          jsonrpc: "2.0",
          id: "b",
          method: "tools/call",
          params: { name: "stat", arguments: { path: "batch" } },
        },
        42,
        { jsonrpc: "2.0", id: "c", method: "nope" },
      ],
      { key }
    )
    expect(batch.map((response: { id: unknown }) => response.id)).toEqual([
      "a",
      "b",
      null,
      "c",
    ])
    expect(JSON.parse(batch[1].result.content[0].text)).toMatchObject({
      key: "batch",
      kind: "directory",
    })
    expect(batch[2].error.code).toBe(-32600)
    expect(batch[3].error.code).toBe(-32601)

    const onlyNotes = await mcpPost(
      [
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 5, result: {} },
      ],
      { key }
    )
    expect(onlyNotes.status).toBe(202)

    const tooMany = await mcpRpc(
      Array.from({ length: 51 }, (_, id) => ({
        jsonrpc: "2.0",
        id,
        method: "ping",
      })),
      { key }
    )
    expect(tooMany.error.code).toBe(-32600)
  })

  it("negotiates the protocol version", async () => {
    const key = await mcpToken()
    const init = async (params?: unknown) =>
      (
        await mcpRpc(
          { jsonrpc: "2.0", id: 1, method: "initialize", params },
          { key }
        )
      ).result
    for (const version of [
      "2024-11-05",
      "2025-03-26",
      "2025-06-18",
      "2025-11-25",
    ]) {
      expect(
        (await init({ protocolVersion: version, capabilities: {} }))
          .protocolVersion
      ).toBe(version)
    }
    expect(
      (await init({ protocolVersion: "2099-01-01" })).protocolVersion
    ).toBe(MCP_LATEST_PROTOCOL_VERSION)
    const bare = await init()
    expect(bare).toMatchObject({
      protocolVersion: MCP_LATEST_PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: "davflare" },
    })
    expect(typeof bare.instructions).toBe("string")

    // Legacy: `initialized` sent as a request answers {}.
    expect(
      (
        await mcpRpc(
          { jsonrpc: "2.0", id: 2, method: "notifications/initialized" },
          { key }
        )
      ).result
    ).toEqual({})
  })

  it("lists the 25 legacy tools in order with schemas and annotations", async () => {
    const key = await mcpToken()
    const tools = (
      await mcpRpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { key })
    ).result.tools as McpTool[]
    expect(tools.map((tool) => tool.name)).toEqual([...MCP_TOOL_NAMES])
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe("object")
      expect(typeof tool.description).toBe("string")
      for (const hint of [
        "readOnlyHint",
        "destructiveHint",
        "idempotentHint",
        "openWorldHint",
      ] as const) {
        expect(typeof tool.annotations[hint], `${tool.name}.${hint}`).toBe(
          "boolean"
        )
      }
    }
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]))
    const readOnly = tools
      .filter((tool) => tool.annotations.readOnlyHint)
      .map((tool) => tool.name)
    expect(readOnly).toEqual([
      "list",
      "download",
      "zip",
      "search",
      "stat",
      "share_list",
      "trash_list",
      "sites_list",
      "pull",
      "image_list",
    ])
    expect(byName.delete!.annotations).toMatchObject({
      destructiveHint: true,
      readOnlyHint: false,
    })
    expect(byName.share_create!.annotations.openWorldHint).toBe(true)
    expect(byName.upload!.inputSchema.required).toEqual(["name", "content"])
    expect(byName.upload!.inputSchema.properties.encoding).toMatchObject({
      enum: ["utf8", "base64"],
      default: "utf8",
    })
    expect(byName.image_upload!.inputSchema.properties.encoding!.default).toBe(
      "base64"
    )
    expect(byName.download!.inputSchema.properties.partSize!.maximum).toBe(
      1048576
    )
    expect(byName.list!.inputSchema.properties.limit).toMatchObject({
      minimum: 1,
      maximum: 1000,
    })
    expect(byName.search!.inputSchema.properties.limit).toMatchObject({
      minimum: 1,
      maximum: 500,
    })
  })

  it("lists only the reading tools to a read-only token", async () => {
    const key = await mcpToken({ readOnly: true })
    const tools = (
      await mcpRpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { key })
    ).result.tools as McpTool[]
    expect(tools.length).toBeGreaterThan(0)
    expect(tools.every((tool) => tool.annotations.readOnlyHint)).toBe(true)
    expect(tools.map((tool) => tool.name)).toEqual(
      MCP_TOOL_NAMES.filter((name) => tools.some((tool) => tool.name === name))
    )
    expect(tools.map((tool) => tool.name)).not.toContain("delete")
  })

  it("400s an unsupported MCP-Protocol-Version header, except on initialize", async () => {
    const key = await mcpToken()
    const post = (body: unknown, version?: string) =>
      mcpPost(body, {
        key,
        headers:
          version === undefined ? {} : { "MCP-Protocol-Version": version },
      })
    expect((await post(ping)).status).toBe(200)
    for (const version of ["2025-06-18", "2025-11-25", " 2025-03-26 "])
      expect((await post(ping, version)).status, version).toBe(200)
    for (const version of ["2099-01-01", "latest", ""]) {
      const res = await post(ping, version)
      expect(res.status, version).toBe(400)
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
      expect(await res.json()).toMatchObject({
        id: null,
        error: {
          code: -32600,
          message: "Unsupported MCP-Protocol-Version",
          data: { requested: version, supported: expect.any(Array) },
        },
      })
    }
    const init = await post(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2099-01-01" },
      },
      "2099-01-01"
    )
    expect(init.status).toBe(200)
    expect(
      ((await init.json()) as { result: { protocolVersion: string } }).result
        .protocolVersion
    ).toBe(MCP_LATEST_PROTOCOL_VERSION)
  })

  it("validates tools/call params and reports unknown tools as tool errors", async () => {
    const key = await mcpToken()
    const noName = await mcpRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { arguments: {} },
      },
      { key }
    )
    expect(noName.error).toEqual({
      code: -32602,
      message: "Invalid params",
      data: "tools/call requires params.name",
    })
    const badArgs = await mcpRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list", arguments: "{oops" },
      },
      { key }
    )
    expect(badArgs.error.code).toBe(-32602)

    // arguments as a JSON string (legacy)
    await putFile("docs/hi.txt", "hello")
    const stringArgs = await mcpRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list", arguments: '{"path":"docs"}' },
      },
      { key }
    )
    expect(JSON.parse(stringArgs.result.content[0].text).items[0].name).toBe(
      "hi.txt"
    )

    const unknown = await mcpTool("nope", {}, { key })
    expect(unknown).toMatchObject({ ok: false, text: "Unknown tool: nope" })
  })

  it("adds structuredContent for object results only for 2025-06-18+ clients", async () => {
    const key = await mcpToken()
    await putFile("docs/hi.txt", "hello")
    const legacy = await mcpTool("stat", { path: "docs/hi.txt" }, { key })
    expect(legacy.result.structuredContent).toBeUndefined()
    expect(Object.keys(legacy.result)).toEqual(["content"])

    const modern = await mcpTool(
      "stat",
      { path: "docs/hi.txt" },
      { key, headers: { "MCP-Protocol-Version": "2025-06-18" } }
    )
    expect(modern.result.structuredContent).toEqual(modern.json)
    // Arrays and plain-text results stay text only.
    const shares = await mcpTool(
      "share_list",
      {},
      { key, headers: { "MCP-Protocol-Version": "2025-11-25" } }
    )
    expect(shares.result.structuredContent).toBeUndefined()
    const failed = await mcpTool(
      "stat",
      { path: "missing" },
      { key, headers: { "MCP-Protocol-Version": "2025-06-18" } }
    )
    expect(failed.result).toEqual({
      content: [{ type: "text", text: "文件不存在" }],
      isError: true,
    })
  })
})
