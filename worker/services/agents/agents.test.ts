/** Agents tree rules (legacy _mcpAgent.ts): layers, rel paths, secret detection. */
import { describe, expect, it } from "vitest"
import { HttpError } from "../../core/http"
import { agentPushTarget, assertAgentFileAllowed, mcpJsonHasRawSecrets, planAgentLayers, sanitizeAgentRelPath } from "."

function message(fn: () => unknown): string {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(HttpError)
    return (error as HttpError).message
  }
  throw new Error("expected a throw")
}

describe("agents tree", () => {
  it("plans layers global → agent → project", () => {
    expect(planAgentLayers({})).toEqual({ typeFilter: null, layers: [{ layer: "global", prefix: "agents/global/" }] })
    expect(planAgentLayers({ agent: " Cursor ", project: "Davflare", type: "RULES" })).toEqual({
      typeFilter: "rules",
      layers: [
        { layer: "global", prefix: "agents/global/" },
        { layer: "agent", prefix: "agents/cursor/" },
        { layer: "project", prefix: "agents/cursor/Davflare/" },
      ],
    })
    expect(agentPushTarget({ agent: "codex" })).toEqual({ layer: "agent", prefix: "agents/codex/" })
    expect(agentPushTarget({})).toEqual({ layer: "global", prefix: "agents/global/" })
  })

  it("rejects bad selectors with the legacy messages", () => {
    expect(message(() => planAgentLayers({ agent: "  " }))).toBe("agent is empty")
    expect(message(() => planAgentLayers({ agent: "global" }))).toContain("omit agent")
    expect(message(() => planAgentLayers({ agent: "a_b" }))).toBe("agent must be a lowercase slug like cursor")
    expect(message(() => planAgentLayers({ project: "x" }))).toBe("project requires agent")
    expect(message(() => planAgentLayers({ agent: "cursor", project: ".." }))).toBe("project must be a single path segment")
    expect(message(() => planAgentLayers({ agent: "cursor", project: "mcp" }))).toBe("project cannot be skills, rules, or mcp")
    expect(message(() => planAgentLayers({ type: "docs" }))).toBe("type must be skills, rules, or mcp")
  })

  it("normalises relative paths and refuses escapes", () => {
    expect(sanitizeAgentRelPath(" /skills//a/./SKILL.md ")).toBe("skills/a/SKILL.md")
    expect(message(() => sanitizeAgentRelPath("/"))).toBe("path is required")
    expect(message(() => sanitizeAgentRelPath("skills/../../x"))).toBe("path cannot contain '..'")
    expect(message(() => sanitizeAgentRelPath("skills\\x"))).toBe("path cannot contain '..'")
    expect(message(() => sanitizeAgentRelPath("skills/_$flaredrive$/x"))).toBe("禁止写入内部目录")
  })

  it("detects raw secrets in mcp.json", () => {
    expect(mcpJsonHasRawSecrets('{"headers":{"Authorization":"Bearer ${env:DAVFLARE_API_KEY}"}}')).toBe(false)
    expect(mcpJsonHasRawSecrets("Bearer ${env:DAVFLARE_API_KEY}")).toBe(false)
    expect(mcpJsonHasRawSecrets('{"headers":{"Authorization":"Bearer fd_0123456789abcdef0123456789abcdef"}}')).toBe(true)
    expect(mcpJsonHasRawSecrets("Authorization: Bearer sk-live-secret")).toBe(true)
    expect(mcpJsonHasRawSecrets('{"headers":{"X-Api-Key":"fd_0123456789abcdef01234567"}}')).toBe(true)
    expect(mcpJsonHasRawSecrets('{"headers":{"X-Api-Key":"${env:KEY}"}}')).toBe(false)

    const raw = new TextEncoder().encode('{"headers":{"Authorization":"Bearer abc"}}')
    expect(message(() => assertAgentFileAllowed("mcp/MCP.json", raw))).toContain("mcp/MCP.json: mcp.json must not contain raw API keys")
    expect(() => assertAgentFileAllowed("rules/notes.md", raw)).not.toThrow()
  })
})
