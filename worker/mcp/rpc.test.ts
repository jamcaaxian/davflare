/** Pure pieces: JSON-RPC handling, negotiation, encodings (legacy mcp.test.ts "mcp protocol"). */
import { describe, expect, it } from "vitest"
import { MCP_LATEST_PROTOCOL_VERSION, MCP_TOOL_NAMES } from "@shared/api/mcp"
import {
  decodeBase64,
  decodeContent,
  encodeBase64,
  isUtf8Text,
  readStreamSlice,
} from "./bytes"
import { MCP_TOOLS } from "./catalog"
import { errorOutput, jsonOutput, toToolResult } from "./result"
import {
  handleRpcBody,
  negotiateProtocolVersion,
  parseToolCall,
  wantsStructuredContent,
  type RpcOptions,
} from "./rpc"

const options = (calls: string[] = []): RpcOptions => ({
  callTool: async (name, args) => {
    calls.push(name)
    return jsonOutput({ name, args })
  },
})

describe("catalog", () => {
  it("has the 25 legacy tools in order, each with a title and annotations", () => {
    expect(MCP_TOOLS.map((tool) => tool.name)).toEqual([...MCP_TOOL_NAMES])
    expect(MCP_TOOLS).toHaveLength(25)
    for (const tool of MCP_TOOLS) {
      expect(tool.title.length).toBeGreaterThan(0)
      if (tool.annotations.readOnlyHint)
        expect(tool.annotations.destructiveHint).toBe(false)
    }
  })
})

describe("JSON-RPC", () => {
  it("parses, dispatches and answers in batch order", async () => {
    const calls: string[] = []
    const reply = await handleRpcBody(
      JSON.stringify([
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "list", arguments: { path: "" } },
        },
        { jsonrpc: "2.0", method: "notifications/progress" },
        {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "stat", arguments: '{"path":"a"}' },
        },
      ]),
      options(calls)
    )
    expect(calls).toEqual(["list", "stat"])
    expect(
      Array.isArray(reply) && reply.map((response) => response.id)
    ).toEqual([1, 2])
  })

  it("returns null when nothing needs an answer", async () => {
    expect(
      await handleRpcBody(
        '{"jsonrpc":"2.0","method":"notifications/initialized"}',
        options()
      )
    ).toBeNull()
    expect(
      await handleRpcBody('[{"jsonrpc":"2.0","id":3,"result":{}}]', options())
    ).toBeNull()
  })

  it("rejects bad bodies", async () => {
    expect(await handleRpcBody("{", options())).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    })
    expect(await handleRpcBody('"x"', options())).toMatchObject({
      error: { code: -32600 },
    })
    expect(
      await handleRpcBody('{"id":1,"method":""}', options())
    ).toMatchObject({ id: 1, error: { code: -32600 } })
    expect(await handleRpcBody("[1]", options())).toEqual([
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid Request" },
      },
    ])
  })

  it("parses tools/call params like legacy", () => {
    expect(parseToolCall({ name: "list" })).toEqual({ name: "list", args: {} })
    expect(parseToolCall({ name: "list", arguments: null })).toEqual({
      name: "list",
      args: {},
    })
    expect(parseToolCall({ name: "list", arguments: '{"path":"x"}' })).toEqual({
      name: "list",
      args: { path: "x" },
    })
    expect(parseToolCall({ name: "list", arguments: "[1]" })).toEqual({
      error: "tools/call arguments must be an object",
    })
    expect(parseToolCall({ arguments: {} })).toEqual({
      error: "tools/call requires params.name",
    })
  })

  it("negotiates versions and decides on structuredContent from the header", () => {
    expect(negotiateProtocolVersion("2024-11-05")).toBe("2024-11-05")
    expect(negotiateProtocolVersion("1999-01-01")).toBe(
      MCP_LATEST_PROTOCOL_VERSION
    )
    expect(negotiateProtocolVersion(undefined)).toBe(
      MCP_LATEST_PROTOCOL_VERSION
    )
    expect(wantsStructuredContent(null)).toBe(false)
    expect(wantsStructuredContent("2025-03-26")).toBe(false)
    expect(wantsStructuredContent("2025-06-18")).toBe(true)
    expect(wantsStructuredContent("2030-01-01")).toBe(true)
    expect(wantsStructuredContent("latest")).toBe(false)
  })

  it("serialises tool outcomes in the legacy shape", () => {
    expect(toToolResult(jsonOutput({ a: 1 }), false)).toEqual({
      content: [{ type: "text", text: '{"a":1}' }],
    })
    expect(toToolResult(jsonOutput({ a: 1 }), true)).toEqual({
      content: [{ type: "text", text: '{"a":1}' }],
      structuredContent: { a: 1 },
    })
    expect(toToolResult(jsonOutput([1]), true)).toEqual({
      content: [{ type: "text", text: "[1]" }],
    })
    expect(
      toToolResult(jsonOutput({ big: "x".repeat(1024 * 1024) }), true)
        .structuredContent
    ).toBeUndefined()
    expect(toToolResult(errorOutput("boom"), true)).toEqual({
      content: [{ type: "text", text: "boom" }],
      isError: true,
    })
  })
})

describe("encodings", () => {
  it("decodes utf8 and base64 content with the legacy errors", () => {
    const utf8 = decodeContent("hi 你好", "utf8")
    expect(utf8.ok && new TextDecoder().decode(utf8.bytes)).toBe("hi 你好")
    const b64 = decodeContent("aGk=", "BASE64")
    expect(b64.ok && new TextDecoder().decode(b64.bytes)).toBe("hi")
    expect(decodeContent("aGk", undefined, "base64")).toMatchObject({
      ok: true,
    })
    expect(decodeContent("@@", "base64")).toEqual({
      ok: false,
      error: "Invalid base64 content",
    })
    expect(decodeContent("x", "hex")).toEqual({
      ok: false,
      error: "encoding must be utf8 or base64",
    })
  })

  it("decodes forgiving base64 exactly like atob", () => {
    const samples = [
      "",
      "QQ==",
      "QUI=",
      "QUJD",
      "QUJDRA",
      " QU\nJD\tRA== ",
      "/+8=",
      "_-8",
    ]
    for (const sample of samples) {
      const expected =
        sample === "_-8" ? atob("/+8") : atob(sample.replace(/\s/g, ""))
      expect(String.fromCharCode(...decodeBase64(sample)), sample).toBe(
        expected
      )
    }
    for (const bad of ["Q", "QQ=Q", "QQ===", "Q===", "QQ=", "é"]) {
      expect(() => decodeBase64(bad), bad).toThrow()
    }
    const bytes = new Uint8Array(70_000).map((_, index) => (index * 31) % 256)
    expect(decodeBase64(encodeBase64(bytes))).toEqual(bytes)
  })

  it("tells text from binary", () => {
    expect(isUtf8Text(new TextEncoder().encode("plain ✓"))).toBe(true)
    expect(isUtf8Text(new Uint8Array([0x61, 0x00]))).toBe(false)
    expect(isUtf8Text(new Uint8Array([0xff, 0xfe]))).toBe(false)
  })

  it("reads a slice of a stream across chunk boundaries", async () => {
    const stream = () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of [
            [0, 1, 2],
            [3, 4],
            [5, 6, 7, 8],
          ])
            controller.enqueue(new Uint8Array(chunk))
          controller.close()
        },
      })
    expect([...(await readStreamSlice(stream(), 2, 5))]).toEqual([
      2, 3, 4, 5, 6,
    ])
    expect([...(await readStreamSlice(stream(), 7, 10))]).toEqual([7, 8])
    expect([...(await readStreamSlice(stream(), 0, 9))]).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8,
    ])
  })
})
