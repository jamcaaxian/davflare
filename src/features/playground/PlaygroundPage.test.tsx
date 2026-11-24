import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { McpTool } from "@shared/api"

import { CONFIG, ME, renderApp } from "@/test/app-harness"
import { routeFetch, type RecordedCall } from "@/test/render-providers"

afterEach(() => vi.unstubAllGlobals())

const annotations = (readOnly: boolean, destructive = !readOnly) => ({
  readOnlyHint: readOnly,
  destructiveHint: destructive,
  idempotentHint: true,
  openWorldHint: false,
})

const TOOLS: McpTool[] = [
  {
    name: "list",
    title: "List folder",
    description: "List files and folders at path (depth 1).",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          default: "",
          description: "Folder key; empty string is the root",
        },
        limit: { type: "number", minimum: 1, maximum: 1000 },
      },
    },
    annotations: annotations(true),
  },
  {
    name: "mkdir",
    title: "Create folder",
    description: "Create a folder.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Folder key to create" },
      },
      required: ["path"],
    },
    annotations: annotations(false, false),
  },
  {
    name: "delete",
    title: "Delete",
    description: "Delete a file or folder.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        hard: { type: "boolean", default: false },
      },
      required: ["path"],
    },
    annotations: annotations(false),
  },
]

type Body = {
  method: string
  id?: number
  params?: { name: string; arguments: Record<string, unknown> }
}

function mcpServer(
  onCall: (
    name: string,
    args: Record<string, unknown>,
    call: RecordedCall
  ) => unknown
) {
  return (call: RecordedCall) => {
    const body = call.body as Body
    const reply = (result: unknown) =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }), {
        headers: { "Content-Type": "application/json" },
      })
    if (call.headers.get("Authorization") === "Bearer fd_wrong") {
      return new Response(
        JSON.stringify({
          error: { code: "unauthorized", message: "无效的 API 密钥" },
        }),
        {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }
      )
    }
    switch (body.method) {
      case "initialize":
        return reply({
          protocolVersion: "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "davflare", version: "2.0.0" },
        })
      case "notifications/initialized":
        return new Response(null, { status: 202 })
      case "tools/list":
        return reply({ tools: TOOLS })
      case "tools/call":
        return reply(onCall(body.params!.name, body.params!.arguments, call))
      default:
        return new Response("Not Found", { status: 404 })
    }
  }
}

function setup(
  onCall: Parameters<typeof mcpServer>[0] = () => ({
    content: [{ type: "text", text: '{"items":[]}' }],
  })
) {
  const fetch = routeFetch({
    "GET /api/auth/me": { json: ME },
    "GET /api/config": { json: CONFIG },
    "POST /mcp": mcpServer(onCall),
  })
  renderApp("/playground")
  return fetch
}

const toolCalls = (fetch: ReturnType<typeof routeFetch>) =>
  fetch
    .find("POST", "/mcp")
    .filter((call) => (call.body as Body).method === "tools/call")

describe("PlaygroundPage", () => {
  it("connects with the session, lists tools with badges and runs list by default", async () => {
    const fetch = setup((name, args) => ({
      content: [
        {
          type: "text",
          text: JSON.stringify({ tool: name, args, items: [{ key: "docs" }] }),
        },
      ],
    }))
    const connection = await screen.findByTestId("connection")
    await waitFor(() =>
      expect(connection).toHaveAttribute("data-status", "ready")
    )
    expect(within(connection).getByText(/davflare 2\.0\.0/)).toBeInTheDocument()
    expect(
      fetch.find("POST", "/mcp")[0]!.headers.get("Authorization")
    ).toBeNull()

    const tools = screen.getByRole("complementary", { name: "Tools" })
    expect(
      within(tools)
        .getAllByRole("button")
        .map((button) => button.getAttribute("data-tool"))
    ).toEqual(["list", "mkdir", "delete"])
    const listRow = within(tools).getByRole("button", { name: /list/ })
    expect(listRow).toHaveAttribute("aria-current", "true")
    expect(within(listRow).getByText("Read-only")).toBeInTheDocument()
    expect(
      within(tools).getByRole("button", { name: /delete/ })
    ).toHaveTextContent("Destructive")
    expect(
      within(tools).getByRole("button", { name: /mkdir/ })
    ).toHaveTextContent("Writes")

    const runner = screen.getByTestId("tool-runner")
    expect(runner).toHaveAttribute("data-tool", "list")
    await userEvent.click(within(runner).getByTestId("run-tool"))
    const result = await screen.findByTestId("run-result")
    expect(result).toHaveAttribute("data-outcome", "ok")
    expect(within(result).getByTestId("result-body").textContent).toContain(
      '"key": "docs"'
    )
    expect(toolCalls(fetch)[0]!.body).toMatchObject({
      params: { name: "list", arguments: {} },
    })
    expect(toolCalls(fetch)[0]!.headers.get("MCP-Protocol-Version")).toBe(
      "2025-11-25"
    )
  })

  it("fills the generated form, switches to JSON and shows tool errors", async () => {
    const fetch = setup((name) =>
      name === "delete"
        ? { content: [{ type: "text", text: "文件不存在" }], isError: true }
        : { content: [{ type: "text", text: '{"created":true}' }] }
    )
    await waitFor(() =>
      expect(screen.getByTestId("connection")).toHaveAttribute(
        "data-status",
        "ready"
      )
    )
    const tools = screen.getByRole("complementary", { name: "Tools" })

    await userEvent.click(within(tools).getByRole("button", { name: /mkdir/ }))
    let runner = screen.getByTestId("tool-runner")
    expect(runner).toHaveAttribute("data-tool", "mkdir")
    expect(
      within(runner).getByText("This tool changes what is stored in the drive.")
    ).toBeInTheDocument()
    await userEvent.type(within(runner).getByLabelText("path"), "photos/2024")
    await userEvent.click(within(runner).getByTestId("run-tool"))
    await waitFor(() => expect(toolCalls(fetch)).toHaveLength(1))
    expect(toolCalls(fetch)[0]!.body).toMatchObject({
      params: { name: "mkdir", arguments: { path: "photos/2024" } },
    })

    await userEvent.click(within(tools).getByRole("button", { name: /delete/ }))
    runner = screen.getByTestId("tool-runner")
    await userEvent.click(within(runner).getByRole("button", { name: "JSON" }))
    const editor = within(runner).getByTestId("args-json")
    expect(JSON.parse((editor as HTMLTextAreaElement).value)).toEqual({
      path: "",
    })
    await userEvent.clear(editor)
    await userEvent.type(editor, '{{"path":"gone.txt","hard":true}')
    await userEvent.keyboard("{Control>}{Enter}{/Control}")
    const result = await screen.findByTestId("run-result")
    expect(result).toHaveAttribute("data-outcome", "tool-error")
    expect(within(result).getByTestId("result-body")).toHaveTextContent(
      "文件不存在"
    )
    expect(toolCalls(fetch)[1]!.body).toMatchObject({
      params: { name: "delete", arguments: { path: "gone.txt", hard: true } },
    })

    // Broken JSON is caught before anything is sent.
    await userEvent.clear(editor)
    await userEvent.type(editor, "{{oops")
    await userEvent.click(within(runner).getByTestId("run-tool"))
    expect(await within(runner).findByRole("alert")).toHaveTextContent(
      "Not valid JSON"
    )
    expect(toolCalls(fetch)).toHaveLength(2)
  })

  it("tests a pasted token without the session cookie", async () => {
    const fetch = setup()
    await waitFor(() =>
      expect(screen.getByTestId("connection")).toHaveAttribute(
        "data-status",
        "ready"
      )
    )
    await userEvent.click(screen.getByRole("button", { name: "Access token" }))
    expect(screen.getByTestId("connection")).toHaveAttribute(
      "data-status",
      "idle"
    )

    await userEvent.click(screen.getByRole("button", { name: "Connect" }))
    expect(screen.getByTestId("connection")).toHaveAttribute(
      "data-status",
      "error"
    )
    expect(screen.getByText("Paste an access token first.")).toBeInTheDocument()

    const input = screen.getByLabelText("Access token", { selector: "input" })
    await userEvent.type(input, "fd_wrong")
    await userEvent.click(screen.getByRole("button", { name: "Connect" }))
    await waitFor(() =>
      expect(screen.getByTestId("connection")).toHaveAttribute(
        "data-status",
        "error"
      )
    )
    expect(screen.getByText(/HTTP 401 · 无效的 API 密钥/)).toBeInTheDocument()
    // A wrong token must not sign the owner out.
    expect(window.location.pathname).not.toBe("/login")

    await userEvent.clear(input)
    await userEvent.type(input, "fd_good")
    await userEvent.click(screen.getByRole("button", { name: "Connect" }))
    await waitFor(() =>
      expect(screen.getByTestId("connection")).toHaveAttribute(
        "data-status",
        "ready"
      )
    )
    const last = fetch.find("POST", "/mcp").at(-1)!
    expect(last.headers.get("Authorization")).toBe("Bearer fd_good")
    const init = fetch.mock.mock.calls.at(-1)![1] as RequestInit
    expect(init.credentials).toBe("omit")
  })

  it("copies a curl with an env placeholder and links to the client setup", async () => {
    const user = userEvent.setup()
    setup()
    await waitFor(() =>
      expect(screen.getByTestId("connection")).toHaveAttribute(
        "data-status",
        "ready"
      )
    )
    await user.click(screen.getByRole("button", { name: /Copy curl/ }))
    // userEvent installs its own clipboard, so read back what was written through it.
    const curl = await navigator.clipboard.readText()
    expect(curl).toContain("$DAVFLARE_API_KEY")
    expect(curl).toContain('"name":"list"')
    expect(screen.getByRole("link", { name: /Client setup/ })).toHaveAttribute(
      "href",
      "/settings/integrations"
    )
  })
})
