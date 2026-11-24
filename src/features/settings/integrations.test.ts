import { describe, expect, it } from "vitest"

import {
  backupCrontab,
  claudeCodeMcpCommand,
  claudeDesktopMcpJson,
  containsRawKey,
  cursorMcpJson,
  davflareSkillMarkdown,
  mobileCurl,
  normalizeOrigin,
  picgoValues,
  sharexSxcu,
  typoraCommand,
  upicValues,
  uploadEndpoint,
  webdavEndpoint,
} from "./integrations"

const ORIGIN = "https://drive.example.com"

describe("integration exports", () => {
  it("normalises origins and builds endpoints", () => {
    expect(normalizeOrigin("drive.example.com/foo")).toBe(ORIGIN)
    expect(normalizeOrigin("ftp://x")).toBe("")
    expect(webdavEndpoint(ORIGIN)).toBe(`${ORIGIN}/webdav/`)
    expect(uploadEndpoint(ORIGIN, "/Inbox")).toBe(
      `${ORIGIN}/api/upload?path=Inbox%2F`
    )
    expect(uploadEndpoint(ORIGIN, "_$flaredrive$/x")).toBe(
      `${ORIGIN}/api/upload`
    )
  })

  it("MCP configs reference the environment variable, never a key", () => {
    const cursor = JSON.parse(cursorMcpJson(ORIGIN))
    expect(cursor.mcpServers.davflare.url).toBe(`${ORIGIN}/mcp`)
    expect(cursor.mcpServers.davflare.headers.Authorization).toBe(
      "Bearer ${env:DAVFLARE_API_KEY}"
    )
    expect(claudeDesktopMcpJson(ORIGIN)).toContain("mcp-remote")
    expect(claudeDesktopMcpJson(ORIGIN)).toContain("${DAVFLARE_API_KEY}")
  })

  it("the Claude Code command keeps the variable literal inside single quotes", () => {
    const command = claudeCodeMcpCommand(ORIGIN)
    const json = /add-json davflare '(.*)'/.exec(command)?.[1]
    expect(JSON.parse(json!)).toEqual({
      type: "http",
      url: `${ORIGIN}/mcp`,
      headers: { Authorization: "Bearer ${DAVFLARE_API_KEY}" },
    })
  })

  it("every export uses the placeholder and passes the raw-key scan", () => {
    const all = [
      sharexSxcu(ORIGIN),
      typoraCommand(ORIGIN),
      upicValues(ORIGIN),
      picgoValues(ORIGIN),
      backupCrontab(ORIGIN),
      mobileCurl(ORIGIN, "Inbox", "upload"),
      davflareSkillMarkdown(ORIGIN),
      cursorMcpJson(ORIGIN),
    ]
    for (const text of all) expect(containsRawKey(text)).toBe(false)
    expect(sharexSxcu(ORIGIN)).toContain("YOUR_API_KEY")
    expect(containsRawKey("Authorization: Bearer fd_0123456789abcdef")).toBe(
      true
    )
  })

  it("the skill points at this origin", () => {
    expect(davflareSkillMarkdown(ORIGIN)).toContain(`${ORIGIN}/settings/access`)
  })
})
