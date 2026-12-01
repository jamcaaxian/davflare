import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import type { SetupResponse } from "@shared/api/setup"
import { R2_KEYS } from "@shared/constants"
import { DEFAULT_FEATURE_FLAGS } from "@shared/api/config"
import { checkCredentials, checkHttps, checkSitesHost } from "../services/setup"
import { call, createToken, ownerBasic, useFreshState } from "../test/helpers"

async function setup(
  init: { headers?: HeadersInit } = {},
  url = "/api/setup"
): Promise<SetupResponse> {
  const res = await call(url, {
    headers: { Authorization: ownerBasic(), ...init.headers },
  })
  expect(res.status).toBe(200)
  expect(res.headers.get("Cache-Control")).toBe("no-store")
  return (await res.json()) as SetupResponse
}

function byId(report: SetupResponse) {
  return Object.fromEntries(report.checks.map((check) => [check.id, check]))
}

async function setFlags(patch: Record<string, boolean>) {
  const res = await call("/api/config", {
    method: "PATCH",
    json: patch,
    headers: { Authorization: ownerBasic() },
  })
  expect(res.status).toBe(200)
}

describe("GET /api/setup", () => {
  useFreshState()

  it("is owner only", async () => {
    expect((await call("/api/setup")).status).toBe(401)
    const { key } = await createToken({ name: "ci" })
    expect(
      (
        await call("/api/setup", {
          headers: { Authorization: `Bearer ${key}` },
        })
      ).status
    ).toBe(401)
  })

  it("reports every check with the legacy envelope plus v2 fields", async () => {
    const report = await setup()
    expect(report.checks.map((check) => check.id)).toEqual([
      "credentials",
      "https",
      "r2",
      "assets",
      "webdav",
      "flags",
      "sitesHost",
      "mcp",
    ])
    const checks = byId(report)
    expect(checks.credentials.status).toBe("green")
    expect(checks.https.status).toBe("green")
    expect(checks.r2.status).toBe("green")
    expect(checks.flags).toMatchObject({
      status: "green",
      flags: DEFAULT_FEATURE_FLAGS,
    })
    expect(checks.sitesHost.status).toBe("green")
    for (const check of report.checks) {
      expect(check.title.zh && check.title.en).toBeTruthy()
      expect(typeof check.durationMs).toBe("number")
    }
    expect(report.origin).toBe("https://drive.test")
    expect(report.mcpUrl).toBe("https://drive.test/mcp")
    expect(report.webdavUrl).toBe("https://drive.test/webdav/")
    expect(JSON.parse(report.mcpJson).mcpServers.davflare.url).toBe(
      "https://drive.test/mcp"
    )
    expect(report.sitesHost).toBe("sites.test")
    expect(report.allApplicableGreen).toBe(
      report.checks.every((check) => check.status !== "red")
    )
  })

  it("dispatches WebDAV and MCP probes through the Worker and degrades on missing modules", async () => {
    const checks = byId(await setup())
    // Each probe hits the real route: green once the slice is deployed, warn while it answers 501.
    expect(["green", "warn"]).toContain(checks.webdav.status)
    expect(["green", "warn"]).toContain(checks.mcp.status)
  })

  it("cleans up its probe object and probe token", async () => {
    await setup()
    expect(
      (await env.BUCKET.list({ prefix: R2_KEYS.setupProbe })).objects
    ).toHaveLength(0)
    const keys = (await (
      await call("/api/keys", { headers: { Authorization: ownerBasic() } })
    ).json()) as unknown[]
    expect(keys).toEqual([])
  })

  it("skips or flags checks that follow the feature switches", async () => {
    await setFlags({ webdav: false, mcp: false })
    let checks = byId(await setup())
    expect(checks.webdav.status).toBe("skipped")
    expect(checks.mcp.status).toBe("skipped")
    expect(checks.flags.message.en).toContain("webdav")

    await setFlags({ mcp: true, apiKey: false })
    checks = byId(await setup())
    expect(checks.mcp.status).toBe("red")
  })

  it("judges the transport by the origin it was reached at", async () => {
    const local = byId(await setup({}, "http://localhost:5188/api/setup"))
    expect(local.https.status).toBe("warn")
  })
})

describe("setup checks", () => {
  it("rates credentials", () => {
    expect(
      checkCredentials({ ...env, WEBDAV_USERNAME: "", WEBDAV_PASSWORD: "x" })
        .status
    ).toBe("red")
    expect(
      checkCredentials({
        ...env,
        WEBDAV_USERNAME: "a",
        WEBDAV_PASSWORD: "short",
      }).status
    ).toBe("warn")
    expect(
      checkCredentials({
        ...env,
        WEBDAV_USERNAME: "a",
        WEBDAV_PASSWORD: "a-very-long-password",
      }).status
    ).toBe("green")
  })

  it("rates the transport", () => {
    expect(
      checkHttps(new Request("https://drive.example.com/api/setup")).status
    ).toBe("green")
    expect(
      checkHttps(new Request("http://127.0.0.1:8787/api/setup")).status
    ).toBe("warn")
    expect(
      checkHttps(new Request("http://drive.example.com/api/setup")).status
    ).toBe("red")
  })

  it("rates SITES_HOST like the legacy check, softer when it is merely missing", () => {
    const request = new Request("https://drive.example.com/api/setup")
    const flags = { ...DEFAULT_FEATURE_FLAGS }
    expect(
      checkSitesHost({ ...env, SITES_HOST: "" }, flags, request).status
    ).toBe("warn")
    expect(
      checkSitesHost(
        { ...env, SITES_HOST: "" },
        { ...flags, sites: false, imageHost: false },
        request
      ).status
    ).toBe("skipped")
    expect(
      checkSitesHost(
        { ...env, SITES_HOST: "drive.example.com" },
        flags,
        request
      ).status
    ).toBe("red")
    expect(
      checkSitesHost({ ...env, SITES_HOST: "localhost" }, flags, request).status
    ).toBe("red")
    expect(
      checkSitesHost(
        { ...env, SITES_HOST: "sites.example.com" },
        flags,
        request
      ).status
    ).toBe("green")
  })
})
