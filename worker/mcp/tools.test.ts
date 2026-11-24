/**
 * The 25 tools against real R2 (ported from legacy/src/app/__tests__/mcpEndpoint.test.ts and the
 * behavioural cases of mcp.test.ts: multipart above 1 MiB, paging, zip, publish, pull/push).
 */
import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { MCP_MAX_BYTES, MCP_UPLOAD_PART_SIZE } from "@shared/api/mcp"
import { R2_KEYS } from "@shared/constants"
import {
  call,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"
import { mcpTool, mcpToken, type McpInit } from "../test/mcp"

let auth: McpInit = {}
const tool = (name: string, args: Record<string, unknown> = {}) =>
  mcpTool(name, args, auth)

async function setFlags(patch: Record<string, boolean>) {
  const res = await call("/api/config", {
    method: "PATCH",
    json: patch,
    headers: { Authorization: ownerBasic() },
  })
  expect(res.status).toBe(200)
}

async function text(key: string): Promise<string | null> {
  const object = await env.BUCKET.get(key)
  return object ? object.text() : null
}

function b64(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

describe("mcp tools", () => {
  useFreshState()
  beforeEach(async () => {
    auth = { key: await mcpToken() }
    await putDir("docs")
    await putFile("docs/hi.txt", "hello")
  })

  describe("files", () => {
    it("list / mkdir / stat / search", async () => {
      const list = await tool("list", { path: "docs" })
      expect(list.ok).toBe(true)
      expect(
        list.json.items.map((item: { name: string }) => item.name)
      ).toEqual(["hi.txt"])
      expect((await tool("list", { path: "docs", limit: 0 })).text).toBe(
        "limit 需为 1-1000 的整数"
      )
      expect((await tool("list", { path: "nope" })).text).toBe("目录不存在")
      expect((await tool("list", { path: "docs/hi.txt" })).text).toBe(
        "path 是文件，请使用 /api/download 下载"
      )

      const mkdir = await tool("mkdir", { path: "pics/2024" })
      expect(mkdir.json).toEqual({ key: "pics/2024", created: true })
      expect((await tool("mkdir", { path: "pics/2024/" })).json).toMatchObject({
        created: false,
      })
      expect((await tool("stat", { path: "pics" })).json).toMatchObject({
        key: "pics",
        kind: "directory",
      })
      expect((await tool("stat", { path: "docs/hi.txt" })).json).toMatchObject({
        kind: "file",
        size: 5,
      })

      const search = await tool("search", { query: "hi" })
      expect(
        search.json.items.map((item: { key: string }) => item.key)
      ).toContain("docs/hi.txt")
      expect((await tool("mkdir", { path: "../escape" })).text).toBe(
        "路径不合法"
      )
      expect((await tool("mkdir", { path: "_$flaredrive$/evil" })).text).toBe(
        "禁止访问内部目录"
      )
    })

    it("upload → download → move → copy → delete (soft by default)", async () => {
      const upload = await tool("upload", {
        path: "docs",
        name: "up.txt",
        content: "UP",
        encoding: "utf8",
      })
      expect(upload.json).toEqual({
        key: "docs/up.txt",
        name: "up.txt",
        size: 2,
        path: "docs/",
        overwritten: false,
      })
      expect(await text("docs/up.txt")).toBe("UP")
      // Same name again: renamed like /api/upload; overwrite keeps it.
      expect(
        (await tool("upload", { path: "docs", name: "up.txt", content: "2" }))
          .json.key
      ).toBe("docs/up (2).txt")
      expect(
        (
          await tool("upload", {
            path: "docs",
            name: "up.txt",
            content: "3",
            overwrite: true,
          })
        ).json
      ).toMatchObject({
        key: "docs/up.txt",
        overwritten: true,
      })

      const download = await tool("download", { path: "docs/hi.txt" })
      expect(download.json).toEqual({
        path: "docs/hi.txt",
        size: 5,
        contentType: "text/plain; charset=utf-8",
        encoding: "utf8",
        content: "hello",
      })

      expect(
        (await tool("move", { from: "docs/up.txt", to: "docs/moved.txt" })).json
      ).toEqual({
        from: "docs/up.txt",
        to: "docs/moved.txt",
      })
      expect(await text("docs/moved.txt")).toBe("3")
      expect(await text("docs/up.txt")).toBeNull()
      expect(
        (await tool("copy", { from: "docs/moved.txt", to: "docs/copy.txt" }))
          .json
      ).toEqual({
        from: "docs/moved.txt",
        to: "docs/copy.txt",
        copied: true,
      })
      expect(
        (await tool("copy", { from: "docs/moved.txt", to: "docs/copy.txt" }))
          .text
      ).toBe("目标已存在")

      const del = await tool("delete", { path: "docs/copy.txt" })
      expect(del.json).toMatchObject({
        key: "docs/copy.txt",
        deleted: true,
        soft: true,
      })
      expect(await text("docs/copy.txt")).toBeNull()
      const trash = await tool("trash_list")
      expect(
        trash.json.map((item: { originalKey: string }) => item.originalKey)
      ).toEqual(["docs/copy.txt"])

      const hard = await tool("delete", { path: "docs/moved.txt", hard: true })
      expect(hard.json).toEqual({ key: "docs/moved.txt", deleted: true })
      expect((await tool("trash_list")).json).toHaveLength(1)
    })

    it("names uploads with any script and stores a content type from the extension", async () => {
      const upload = await tool("upload", {
        path: "",
        name: "照片 说明.md",
        content: "# 你好",
      })
      expect(upload.json.key).toBe("照片 说明.md")
      expect(
        (await tool("stat", { path: "照片 说明.md" })).json.contentType
      ).toBe("text/markdown")
      expect(
        (await tool("upload", { path: "docs", name: "empty.txt", content: "" }))
          .text
      ).toBe("文件内容为空")
      expect(
        (
          await tool("upload", {
            path: "docs",
            name: "x.bin",
            content: "@@",
            encoding: "base64",
          })
        ).text
      ).toBe("Invalid base64 content")
      expect(
        (
          await tool("upload", {
            path: "docs",
            name: "x.bin",
            content: "x",
            encoding: "hex",
          })
        ).text
      ).toBe("encoding must be utf8 or base64")
    })

    it("fails gracefully when required arguments are missing", async () => {
      const cases: Array<[string, Record<string, unknown>, string]> = [
        ["upload", { path: "docs" }, "name is required"],
        ["upload", { name: "a.txt" }, "content is required"],
        ["download", {}, "path is required"],
        ["zip", {}, "path is required"],
        ["mkdir", {}, "path is required"],
        ["delete", {}, "path is required"],
        ["search", { query: "  " }, "query is required"],
        ["move", { from: "a" }, "from and to are required"],
        ["copy", { to: "b" }, "from and to are required"],
        ["stat", {}, "path is required"],
        ["share_create", {}, "path is required"],
        ["share_revoke", {}, "token is required"],
        ["trash_restore", {}, "trashKey or trashKeys is required"],
        [
          "trash_empty",
          { trashKeys: ["", " "] },
          "trashKeys must be non-empty strings",
        ],
        ["sites_config", { slug: "x" }, "spa is required"],
        ["sites_delete", {}, "slug is required"],
        ["image_delete", {}, "id is required"],
        ["push", {}, "files is required"],
      ]
      for (const [name, args, message] of cases) {
        const result = await tool(name, args)
        expect(result, name).toMatchObject({ ok: false, text: message })
      }
    })
  })

  describe("transfers", () => {
    it("pages downloads with part / partSize", async () => {
      const paged = await tool("download", {
        path: "docs/hi.txt",
        part: 2,
        partSize: 2,
      })
      expect(paged.json).toMatchObject({
        path: "docs/hi.txt",
        size: 5,
        part: 2,
        totalParts: 3,
        offset: 2,
        length: 2,
      })
      expect(atob(paged.json.content)).toBe("ll")
      expect(
        (await tool("download", { path: "docs/hi.txt", part: 9, partSize: 2 }))
          .text
      ).toBe("part 需在 1-3（共 3 片）")
      expect(
        (await tool("download", { path: "docs", part: 1 })).text
      ).toContain("无法确定文件大小")
      expect(
        (await tool("download", { path: "docs/missing.txt", part: 1 })).text
      ).toBe("文件不存在")
      expect((await tool("download", { path: "docs" })).text).toBe(
        "不能下载目录，请逐个文件下载"
      )
    })

    it("returns binary inline as base64 and refuses inline downloads over 1 MiB", async () => {
      await putFile("docs/bin.dat", new Uint8Array([0, 1, 2, 255]), {
        httpMetadata: { contentType: "application/octet-stream" },
      })
      const bin = await tool("download", { path: "docs/bin.dat" })
      expect(bin.json).toMatchObject({
        encoding: "base64",
        content: "AAEC/w==",
        note: "binary content encoded as base64",
      })

      await putFile("docs/big.bin", new Uint8Array(MCP_MAX_BYTES + 1))
      const big = await tool("download", { path: "docs/big.bin" })
      expect(big.ok).toBe(false)
      expect(big.text).toBe(
        `File larger than 1 MiB (${MCP_MAX_BYTES + 1} bytes). Pass part=1 to page through it, or use the web UI.`
      )
      const last = await tool("download", { path: "docs/big.bin", part: 2 })
      expect(last.json).toMatchObject({
        part: 2,
        totalParts: 2,
        offset: MCP_MAX_BYTES,
        length: 1,
      })
    })

    it("uploads over 1 MiB as multipart (5 MiB parts) and stores the exact bytes", async () => {
      const data = new Uint8Array(MCP_UPLOAD_PART_SIZE + 10)
      for (let index = 0; index < data.length; index++)
        data[index] = (index * 7) % 251
      const big = await tool("upload", {
        path: "docs",
        name: "big.bin",
        content: b64(data),
        encoding: "base64",
      })
      expect(big.ok).toBe(true)
      expect(big.json).toMatchObject({ key: "docs/big.bin", size: data.length })
      expect(typeof big.json.etag).toBe("string")
      const stored = new Uint8Array(
        await (await env.BUCKET.get("docs/big.bin"))!.arrayBuffer()
      )
      expect(stored).toEqual(data)
      // Multipart always replaces (legacy), and never over a folder.
      const again = await tool("upload", {
        path: "docs",
        name: "big.bin",
        content: "a".repeat(MCP_MAX_BYTES + 1),
      })
      expect(again.json).toMatchObject({
        key: "docs/big.bin",
        size: MCP_MAX_BYTES + 1,
      })
      await putDir("docs/folder")
      const onDir = await tool("upload", {
        path: "docs",
        name: "folder",
        content: "a".repeat(MCP_MAX_BYTES + 1),
      })
      expect(onDir.text).toBe("目标已存在且为目录，无法覆盖")
      expect(
        (await env.BUCKET.list({ prefix: "docs/" })).objects.map(
          (object) => object.key
        )
      ).toEqual(["docs/big.bin", "docs/folder", "docs/hi.txt"])
    })

    it("refuses uploads over 25 MB before writing anything", async () => {
      const result = await tool("upload", {
        path: "docs",
        name: "huge.bin",
        content: "x".repeat(25_000_001),
      })
      expect(result.text).toBe(
        "Content larger than 25 MB (MCP cap). Use the web UI or API scripts."
      )
      expect(await env.BUCKET.head("docs/huge.bin")).toBeNull()
    })

    it("zips inline and in pages", async () => {
      const zip = await tool("zip", { path: "docs" })
      expect(zip.json).toMatchObject({
        path: "docs",
        filename: "docs.zip",
        contentType: "application/zip",
        encoding: "base64",
      })
      const bytes = Uint8Array.from(atob(zip.json.content), (char) =>
        char.charCodeAt(0)
      )
      expect(bytes.byteLength).toBe(zip.json.size)
      expect([...bytes.subarray(0, 2)]).toEqual([0x50, 0x4b])

      let first = await tool("zip", { path: "docs", part: 1, partSize: 64 })
      expect(first.json).toMatchObject({
        part: 1,
        offset: 0,
        length: 64,
        size: zip.json.size,
      })
      const total = first.json.totalParts as number
      let joined = atob(first.json.content)
      for (let part = 2; part <= total; part++) {
        first = await tool("zip", { path: "docs", part, partSize: 64 })
        joined += atob(first.json.content)
      }
      expect(joined).toBe(atob(zip.json.content))
      expect(
        (await tool("zip", { path: "docs", part: 99, partSize: 8 })).text
      ).toContain("part 需在")
      expect((await tool("zip", { path: "ghost" })).text).toBe("路径不存在")
      expect((await tool("zip", { path: "_$flaredrive$/" })).text).toBe(
        "禁止访问内部目录"
      )
    })
  })

  describe("shares and trash", () => {
    it("share_create → share_list → share_revoke", async () => {
      const created = await tool("share_create", {
        path: "docs/hi.txt",
        extractCode: "abcd",
        expiresInHours: 24,
      })
      expect(created.ok).toBe(true)
      const token = created.json.token as string
      expect(created.json).toMatchObject({
        url: `https://drive.test/share/${token}`,
        key: "docs/hi.txt",
        hasExtractCode: true,
      })
      expect(created.json.expiresAt).not.toBeNull()
      expect(
        (await tool("share_create", { path: "docs/" })).json
      ).toMatchObject({ key: "docs", isDir: true })
      expect((await tool("share_create", { path: "ghost.txt" })).text).toBe(
        "File not found"
      )
      expect(
        (await tool("share_create", { path: "docs/hi.txt", extractCode: "ab" }))
          .text
      ).toBe("提取码需为 4–32 位")

      const list = await tool("share_list")
      expect(
        list.json.some((share: { token: string }) => share.token === token)
      ).toBe(true)
      const revoked = await tool("share_revoke", { token })
      expect(revoked).toMatchObject({ ok: true, text: "HTTP 204" })
      expect(
        (await tool("share_list")).json.some(
          (share: { token: string }) => share.token === token
        )
      ).toBe(false)
      expect((await call(`/share/${token}`)).status).toBe(404)
    })

    it("trash_restore / trash_empty", async () => {
      await tool("delete", { path: "docs/hi.txt" })
      const trashKey = (await tool("trash_list")).json[0].trashKey as string
      const restored = await tool("trash_restore", { trashKey })
      expect(restored.json).toEqual([{ trashKey, status: "restored" }])
      expect(await text("docs/hi.txt")).toBe("hello")

      await tool("delete", { path: "docs/hi.txt" })
      await putFile("docs/hi.txt", "again")
      const conflict = await tool("trash_restore", {
        trashKeys: [(await tool("trash_list")).json[0].trashKey],
      })
      expect(conflict.json[0].status).toBe("conflict")

      const emptied = await tool("trash_empty")
      expect(emptied).toMatchObject({ ok: true, text: "HTTP 204" })
      expect(
        (await env.BUCKET.list({ prefix: R2_KEYS.trash })).objects
      ).toHaveLength(0)
    })
  })

  describe("sites", () => {
    it("sites_config → sites_list → publish_site → sites_delete", async () => {
      await putFile("sites/demo/index.html", "<h1>demo")
      expect(
        (await tool("sites_config", { slug: "demo", spa: true })).json
      ).toMatchObject({ slug: "demo", spa: true })
      expect(
        (await tool("sites_config", { slug: "ghost", spa: true })).text
      ).toBe("Site not found")
      expect(
        (await tool("sites_config", { slug: "Bad!", spa: true })).text
      ).toBe("Bad slug")

      const listed = await tool("sites_list", { stats: false })
      expect(listed.json.sitesHost).toBe("sites.test")
      expect(
        listed.json.sites.find((site: { slug: string }) => site.slug === "demo")
      ).toMatchObject({ spa: true, stats: null })
      expect((await tool("sites_list")).json.sites[0].stats).toMatchObject({
        objects: 1,
      })

      await putFile("docs/css/app.css", "body{}")
      const published = await tool("publish_site", {
        slug: "Pub",
        source: "/docs/",
      })
      expect(published.json).toEqual({
        slug: "pub",
        source: "docs",
        copied: 2,
        files: [
          { from: "docs/css/app.css", to: "sites/pub/css/app.css" },
          { from: "docs/hi.txt", to: "sites/pub/hi.txt" },
        ],
        sitesHost: "sites.test",
      })
      expect(await text("sites/pub/hi.txt")).toBe("hello")
      expect((await tool("sites_delete", { slug: "pub" })).json).toEqual({
        slug: "pub",
        deleted: 2,
      })
    })

    it("validates publish_site and honours the Sites switch", async () => {
      expect(
        (await tool("publish_site", { slug: "Bad!", source: "docs" })).text
      ).toBe("slug must match [a-z0-9][a-z0-9-]{0,62}")
      expect((await tool("publish_site", { slug: "okslug" })).text).toBe(
        "source is required"
      )
      expect(
        (await tool("publish_site", { slug: "okslug", source: "ghost" })).text
      ).toBe("source folder not found: ghost")
      expect(
        (await tool("publish_site", { slug: "okslug", source: "a/../b" })).text
      ).toBe("source is not a usable folder key")
      expect(
        (await tool("publish_site", { slug: "okslug", source: "docs/hi.txt" }))
          .text
      ).toBe("source folder not found: docs/hi.txt")
      await setFlags({ sites: false })
      expect(
        (await tool("publish_site", { slug: "okslug", source: "docs" })).text
      ).toBe("Sites feature is off (404). Enable the Sites switch to publish.")
    })
  })

  describe("image host", () => {
    it("image_upload → image_list → image_delete", async () => {
      const uploaded = await tool("image_upload", {
        name: "dot.png",
        content: PNG,
      })
      expect(uploaded.ok).toBe(true)
      const id = uploaded.json.id as string
      expect(id).toMatch(/^[0-9a-f]{32}$/)
      expect(uploaded.json).toMatchObject({
        name: "dot.png",
        contentType: "image/png",
        url: `https://sites.test/i/${id}`,
      })
      expect(uploaded.json.markdown).toBe(`![](https://sites.test/i/${id})`)
      expect(await env.BUCKET.head(`${R2_KEYS.images}${id}`)).not.toBeNull()

      const list = await tool("image_list")
      expect(list.json.sitesHost).toBe("sites.test")
      expect(list.json.images.map((image: { id: string }) => image.id)).toEqual(
        [id]
      )
      expect((await tool("image_delete", { id })).json).toEqual({
        id,
        deleted: true,
      })
      expect((await tool("image_delete", { id })).text).toBe("Not Found")
      expect((await tool("image_delete", { id: "nope" })).text).toBe("Bad id")
      expect(
        (await tool("image_upload", { name: "a.txt", content: "aGk=" })).text
      ).toBe("仅支持图片文件")
      expect((await tool("image_upload", { content: "aGk=" })).text).toBe(
        "name is required"
      )
    })

    it("errors with the legacy text while the Image Host switch is off", async () => {
      await setFlags({ imageHost: false })
      expect((await tool("image_list")).text).toBe(
        "Image Host feature is off (404). Enable the Image Host switch to list images."
      )
      expect(
        (await tool("image_upload", { name: "a.png", content: PNG })).text
      ).toContain("to upload images")
      expect(
        (await tool("image_delete", { id: "a".repeat(32) })).text
      ).toContain("to delete images")
    })
  })

  describe("agents pull / push", () => {
    it("pulls nothing from an empty tree", async () => {
      const pulled = await tool("pull")
      expect(pulled.json).toEqual({
        mergeOrder: ["project", "agent", "global"],
        mergeHint:
          "When the same rel exists in more than one layer, apply project > agent > global (project wins).",
        layers: [{ layer: "global", prefix: "agents/global/" }],
        files: [],
      })
    })

    it("walks layers and types in the legacy order and filters by agent/type", async () => {
      await putFile("agents/global/skills/commit/SKILL.md", "global-commit")
      await putFile("agents/cursor/rules/core.md", "CURSOR-RULES")
      await putFile("agents/cursor/rules/deep/nested.md", "NESTED")
      await putFile("agents/cursor/rules/b.md", "B")
      await putFile(
        "agents/cursor/Davflare/skills/deploy/SKILL.md",
        "project-skill"
      )
      await putFile("agents/other-agent/rules/x.md", "OTHER")

      const rules = await tool("pull", { agent: "cursor", type: "rules" })
      expect(rules.json.files.map((file: { rel: string }) => file.rel)).toEqual(
        ["rules/b.md", "rules/core.md", "rules/deep/nested.md"]
      )
      expect(rules.json.files[1]).toEqual({
        key: "agents/cursor/rules/core.md",
        size: 12,
        contentType: "text/plain; charset=utf-8",
        encoding: "utf8",
        content: "CURSOR-RULES",
        layer: "agent",
        type: "rules",
        rel: "rules/core.md",
      })

      const all = await tool("pull", { agent: "Cursor", project: "Davflare" })
      expect(
        all.json.layers.map((layer: { prefix: string }) => layer.prefix)
      ).toEqual(["agents/global/", "agents/cursor/", "agents/cursor/Davflare/"])
      expect(
        all.json.files.map(
          (file: { layer: string; rel: string }) => `${file.layer}:${file.rel}`
        )
      ).toEqual([
        "global:skills/commit/SKILL.md",
        "agent:rules/b.md",
        "agent:rules/core.md",
        "agent:rules/deep/nested.md",
        "project:skills/deploy/SKILL.md",
      ])
    })

    it("pages files over 1 MiB like download", async () => {
      await putFile(
        "agents/global/mcp/big.json",
        new Uint8Array(MCP_MAX_BYTES + 5)
      )
      const pulled = await tool("pull", { type: "mcp" })
      expect(pulled.json.files[0]).toMatchObject({
        key: "agents/global/mcp/big.json",
        size: MCP_MAX_BYTES + 5,
        part: 1,
        totalParts: 2,
        encoding: "base64",
        note: "File larger than 1 MiB. Use download with part=N to read the rest.",
        layer: "global",
        rel: "mcp/big.json",
      })
    })

    it("pushes into the agent or project layer (parents created) and pulls it back", async () => {
      const pushed = await tool("push", {
        agent: "cursor",
        files: [
          { path: "skills/A.md", content: "AAA", encoding: "utf8" },
          { path: "/skills/sub/./B.md", content: "QkI=", encoding: "base64" },
        ],
      })
      expect(pushed.json).toEqual({
        layer: "agent",
        prefix: "agents/cursor/",
        uploaded: [
          { key: "agents/cursor/skills/A.md", layer: "agent" },
          { key: "agents/cursor/skills/sub/B.md", layer: "agent" },
        ],
      })
      expect(await text("agents/cursor/skills/sub/B.md")).toBe("BB")
      expect(await env.BUCKET.head("agents/cursor/skills/sub")).not.toBeNull()

      const project = await tool("push", {
        agent: "cursor",
        project: "myproj",
        files: [{ path: "rules/R.md", content: "R" }],
      })
      expect(project.json).toMatchObject({
        layer: "project",
        prefix: "agents/cursor/myproj/",
      })
      const global = await tool("push", {
        files: [{ path: "rules/g.md", content: "G" }],
      })
      expect(global.json.prefix).toBe("agents/global/")
      // Pushing again replaces the file.
      await tool("push", {
        agent: "cursor",
        files: [{ path: "skills/A.md", content: "AAA2" }],
      })
      expect(await text("agents/cursor/skills/A.md")).toBe("AAA2")

      const pulled = await tool("pull", { agent: "cursor", type: "skills" })
      expect(
        pulled.json.files.map((file: { content: string }) => file.content)
      ).toEqual(["AAA2", "BB"])
    })

    it("refuses raw keys in mcp.json and validates every file before writing any", async () => {
      const leaked = await tool("push", {
        agent: "cursor",
        files: [
          { path: "skills/ok.md", content: "fine" },
          {
            path: "mcp/mcp.json",
            content:
              '{"servers":{"x":{"headers":{"Authorization":"Bearer fd_secret"}}}}',
          },
        ],
      })
      expect(leaked.ok).toBe(false)
      expect(leaked.text).toBe(
        "mcp/mcp.json: mcp.json must not contain raw API keys — use ${env:...} placeholders only"
      )
      expect(await env.BUCKET.head("agents/cursor/skills/ok.md")).toBeNull()

      const placeholder = await tool("push", {
        agent: "cursor",
        files: [
          {
            path: "mcp/mcp.json",
            content:
              '{"headers":{"Authorization":"Bearer ${env:DAVFLARE_API_KEY}"}}',
          },
        ],
      })
      expect(placeholder.ok).toBe(true)
    })

    it("validates selectors and paths with the legacy messages", async () => {
      const cases: Array<[string, Record<string, unknown>, string]> = [
        [
          "push",
          { agent: "BAD!", files: [] },
          "agent must be a lowercase slug like cursor",
        ],
        [
          "push",
          { agent: "global", files: [] },
          "omit agent to use the global layer; 'global' is not an agent slug",
        ],
        [
          "push",
          { agent: "cursor", files: [{ path: "../escape.md", content: "x" }] },
          "path cannot contain '..'",
        ],
        [
          "push",
          { agent: "cursor", files: [{ path: "a.md" }] },
          "a.md: content is required",
        ],
        [
          "push",
          { agent: "cursor", files: ["x"] },
          "each file must be an object",
        ],
        [
          "push",
          { agent: "cursor", files: [{ path: "", content: "x" }] },
          "path is required",
        ],
        ["pull", { type: "nope" }, "type must be skills, rules, or mcp"],
        ["pull", { project: "p" }, "project requires agent"],
        [
          "pull",
          { agent: "cursor", project: "a/b" },
          "project must be a single path segment",
        ],
        [
          "pull",
          { agent: "cursor", project: "skills" },
          "project cannot be skills, rules, or mcp",
        ],
      ]
      for (const [name, args, message] of cases) {
        expect(
          await tool(name, args),
          `${name} ${JSON.stringify(args)}`
        ).toMatchObject({ ok: false, text: message })
      }
    })
  })
})
