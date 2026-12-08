/**
 * Token restrictions on every tool: `readOnly` refuses all writes before anything changes, and a
 * `root` hides everything outside it (reads look like "not found", listings leave it out, writes
 * are refused).
 */
import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { R2_KEYS } from "@shared/constants"
import {
  call,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"
import { mcpTool, mcpToken } from "../test/mcp"

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

async function snapshot(): Promise<string[]> {
  const keys: string[] = []
  let cursor: string | undefined
  do {
    const listing = await env.BUCKET.list({ cursor })
    for (const object of listing.objects) {
      if (
        !object.key.startsWith(R2_KEYS.apiKeys) &&
        !object.key.startsWith(R2_KEYS.apiKeyIndex)
      )
        keys.push(object.key)
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  return keys.sort()
}

async function ownerShare(key: string): Promise<string> {
  const res = await call("/api/shares", {
    method: "POST",
    json: { key },
    headers: { Authorization: ownerBasic() },
  })
  return ((await res.json()) as { token: string }).token
}

describe("read-only tokens", () => {
  useFreshState()
  let key = ""
  beforeEach(async () => {
    key = await mcpToken({ readOnly: true })
    await putDir("docs")
    await putFile("docs/hi.txt", "hello")
    await putFile("sites/demo/index.html", "<h1>demo")
    await putFile("agents/global/rules/r.md", "rule")
  })

  it("can read everything", async () => {
    for (const [name, args] of [
      ["list", { path: "docs" }],
      ["stat", { path: "docs/hi.txt" }],
      ["download", { path: "docs/hi.txt" }],
      ["download", { path: "docs/hi.txt", part: 1 }],
      ["zip", { path: "docs" }],
      ["search", { query: "hi" }],
      ["share_list", {}],
      ["trash_list", {}],
      ["sites_list", {}],
      ["pull", {}],
      ["image_list", {}],
    ] as const) {
      expect((await mcpTool(name, args, { key })).ok, name).toBe(true)
    }
  })

  it("cannot write anything", async () => {
    const shareToken = await ownerShare("docs/hi.txt")
    const before = await snapshot()
    const writes: Array<[string, Record<string, unknown>]> = [
      ["upload", { path: "docs", name: "x.txt", content: "x" }],
      [
        "upload",
        { path: "docs", name: "big.bin", content: "x".repeat(1024 * 1024 + 1) },
      ],
      ["mkdir", { path: "new" }],
      ["delete", { path: "docs/hi.txt" }],
      ["delete", { path: "docs/hi.txt", hard: true }],
      ["move", { from: "docs/hi.txt", to: "docs/moved.txt" }],
      ["copy", { from: "docs/hi.txt", to: "docs/copy.txt" }],
      ["share_create", { path: "docs/hi.txt" }],
      ["share_revoke", { token: shareToken }],
      ["trash_restore", { trashKey: "1-x" }],
      ["trash_empty", {}],
      ["sites_config", { slug: "demo", spa: true }],
      ["sites_delete", { slug: "demo" }],
      ["push", { files: [{ path: "rules/x.md", content: "x" }] }],
      ["publish_site", { slug: "pub", source: "docs" }],
      ["image_upload", { name: "a.png", content: PNG }],
      ["image_delete", { id: "a".repeat(32) }],
    ]
    for (const [name, args] of writes) {
      expect(await mcpTool(name, args, { key }), name).toMatchObject({
        ok: false,
        text: "This token is read-only",
      })
    }
    expect(await snapshot()).toEqual(before)
  })
})

describe("rooted tokens", () => {
  useFreshState()
  let key = ""
  beforeEach(async () => {
    key = await mcpToken({ root: "team" })
    await putDir("team")
    await putFile("team/a.txt", "team-a")
    await putDir("other")
    await putFile("other/secret.txt", "secret")
    await putFile("topfile.txt", "top")
  })

  it("lists only the way down to the root, and the root itself", async () => {
    const root = await mcpTool("list", { path: "" }, { key })
    expect(root.json.items.map((item: { key: string }) => item.key)).toEqual([
      "team",
    ])
    const team = await mcpTool("list", { path: "team" }, { key })
    expect(team.json.items.map((item: { key: string }) => item.key)).toEqual([
      "team/a.txt",
    ])
    expect((await mcpTool("list", { path: "other" }, { key })).text).toBe(
      "目录不存在"
    )

    const deep = await mcpToken({ root: "team/sub" })
    await putFile("team/sub/s.txt", "s")
    const ancestor = await mcpTool("list", { path: "team" }, { key: deep })
    expect(
      ancestor.json.items.map((item: { key: string }) => item.key)
    ).toEqual(["team/sub"])
  })

  it("treats outside paths as missing for reads", async () => {
    const expectations: Array<[string, Record<string, unknown>, string]> = [
      ["stat", { path: "other/secret.txt" }, "文件不存在"],
      ["stat", { path: "topfile.txt" }, "文件不存在"],
      ["download", { path: "other/secret.txt" }, "文件不存在"],
      ["download", { path: "other/secret.txt", part: 1 }, "文件不存在"],
      ["zip", { path: "other" }, "路径不存在"],
      ["delete", { path: "other/secret.txt" }, "文件不存在"],
      [
        "move",
        { from: "other/secret.txt", to: "team/stolen.txt" },
        "文件不存在",
      ],
      [
        "copy",
        { from: "other/secret.txt", to: "team/stolen.txt" },
        "文件不存在",
      ],
      ["share_create", { path: "other/secret.txt" }, "File not found"],
      [
        "publish_site",
        { slug: "team", source: "other" },
        "This token is limited to another folder",
      ],
    ]
    for (const [name, args, message] of expectations) {
      expect(
        await mcpTool(name, args, { key }),
        `${name} ${JSON.stringify(args)}`
      ).toMatchObject({ ok: false, text: message })
    }
    expect(await env.BUCKET.head("other/secret.txt")).not.toBeNull()
    const search = await mcpTool("search", { query: "t" }, { key })
    expect(search.json.items.map((item: { key: string }) => item.key)).toEqual([
      "team/a.txt",
    ])
  })

  it("refuses writes outside the root and allows them inside", async () => {
    for (const [name, args] of [
      ["upload", { path: "other", name: "x.txt", content: "x" }],
      ["upload", { path: "", name: "x.txt", content: "x" }],
      ["mkdir", { path: "elsewhere" }],
      ["move", { from: "team/a.txt", to: "other/a.txt" }],
      ["copy", { from: "team/a.txt", to: "elsewhere/a.txt" }],
      ["push", { files: [{ path: "rules/x.md", content: "x" }] }],
      ["sites_config", { slug: "demo", spa: true }],
      ["sites_delete", { slug: "demo" }],
    ] as const) {
      expect(await mcpTool(name, args, { key }), name).toMatchObject({
        ok: false,
        text: "This token is limited to another folder",
      })
    }
    expect(
      (
        await mcpTool(
          "upload",
          { path: "team", name: "x.txt", content: "x" },
          { key }
        )
      ).ok
    ).toBe(true)
    expect((await mcpTool("mkdir", { path: "team/new" }, { key })).ok).toBe(
      true
    )
    expect(
      (await mcpTool("move", { from: "team/x.txt", to: "team/y.txt" }, { key }))
        .ok
    ).toBe(true)
  })

  it("scopes shares, trash, sites, agents and the image host", async () => {
    const outside = await ownerShare("other/secret.txt")
    const inside = await ownerShare("team/a.txt")
    const shares = await mcpTool("share_list", {}, { key })
    expect(shares.json.map((share: { token: string }) => share.token)).toEqual([
      inside,
    ])
    // Revoking a link the token cannot see changes nothing.
    expect(
      (await mcpTool("share_revoke", { token: outside }, { key })).text
    ).toBe("HTTP 204")
    expect(
      await env.BUCKET.head(`${R2_KEYS.shares}${outside}.json`)
    ).not.toBeNull()
    expect(
      (await mcpTool("share_revoke", { token: inside }, { key })).text
    ).toBe("HTTP 204")
    expect(await env.BUCKET.head(`${R2_KEYS.shares}${inside}.json`)).toBeNull()

    await call("/api/delete?path=other/secret.txt&soft=1", {
      method: "DELETE",
      headers: { Authorization: ownerBasic() },
    })
    expect((await mcpTool("delete", { path: "team/a.txt" }, { key })).ok).toBe(
      true
    )
    const trash = await mcpTool("trash_list", {}, { key })
    expect(
      trash.json.map((item: { originalKey: string }) => item.originalKey)
    ).toEqual(["team/a.txt"])
    const ownerList = (await (
      await call("/api/trash", { headers: { Authorization: ownerBasic() } })
    ).json()) as Array<{ trashKey: string; originalKey: string }>
    const secret = ownerList.find(
      (item) => item.originalKey === "other/secret.txt"
    )!
    const [hidden, missing] = (
      await mcpTool(
        "trash_restore",
        { trashKeys: [secret.trashKey, "1-gone"] },
        { key }
      )
    ).json as Array<{ status: string; message: string }>
    expect(hidden).toMatchObject({ status: "error", message: missing!.message })
    await mcpTool("trash_empty", {}, { key })
    const ownerTrash = await call("/api/trash", {
      headers: { Authorization: ownerBasic() },
    })
    expect(
      ((await ownerTrash.json()) as Array<{ originalKey: string }>).map(
        (item) => item.originalKey
      )
    ).toEqual(["other/secret.txt"])

    await putFile("sites/blog/index.html", "blog")
    const sitesKey = await mcpToken({ root: "sites/blog" })
    const sites = await mcpTool(
      "sites_list",
      { stats: false },
      { key: sitesKey }
    )
    expect(sites.json.sites.map((site: { slug: string }) => site.slug)).toEqual(
      ["blog"]
    )
    expect((await mcpTool("sites_list", {}, { key })).json.sites).toEqual([])

    await putFile("agents/global/rules/g.md", "g")
    await putFile("agents/cursor/rules/c.md", "c")
    const agentKey = await mcpToken({ root: "agents/cursor" })
    const pulled = await mcpTool("pull", { agent: "cursor" }, { key: agentKey })
    expect(pulled.json.files.map((file: { key: string }) => file.key)).toEqual([
      "agents/cursor/rules/c.md",
    ])
    expect(
      (
        await mcpTool(
          "push",
          { agent: "cursor", files: [{ path: "rules/n.md", content: "n" }] },
          { key: agentKey }
        )
      ).ok
    ).toBe(true)

    for (const name of ["image_list", "image_upload", "image_delete"]) {
      expect(
        (
          await mcpTool(
            name,
            { name: "a.png", content: PNG, id: "a".repeat(32) },
            { key }
          )
        ).text,
        name
      ).toBe("This token is limited to a folder")
    }
  })
})
