import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { R2_KEYS } from "@shared/constants"
import { sha256Hex } from "../../core/security"
import {
  basicHeader,
  call,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../../test/helpers"

const SITES = "https://sites.test"
const api = (path: string, init: RequestInit & { json?: unknown } = {}) =>
  call(path, {
    ...init,
    headers: {
      Authorization: ownerBasic(),
      ...(init.headers as Record<string, string>),
    },
  })
const post = (json: unknown) => api("/api/sites", { method: "POST", json })
const site = (path: string, init: RequestInit = {}) =>
  call(`${SITES}${path}`, init)

async function seedRendition(
  etag: string,
  size: "grid" | "view",
  w: number,
  h: number
) {
  await env.BUCKET.put(
    `${R2_KEYS.thumbsV2}${etag}/${size}.webp`,
    new Uint8Array(size === "grid" ? 10 : 20).fill(7),
    {
      httpMetadata: { contentType: "image/webp" },
      customMetadata: { w: String(w), h: String(h) },
    }
  )
}

describe("sites: static hosting (e2e contract)", () => {
  useFreshState()

  it("serves, 404s, redirects, falls back and hides manifests", async () => {
    await putFile("sites/demo/index.html", "<h1>ok</h1>", {
      httpMetadata: { contentType: "text/html" },
    })
    expect(await (await site("/demo/index.html")).text()).toContain("ok")
    expect((await site("/demo/missing-page")).status).toBe(404)

    const redirect = await site("/demo?from=e2e", { redirect: "manual" })
    expect(redirect.status).toBe(301)
    expect(redirect.headers.get("Location")).toBe(`${SITES}/demo/?from=e2e`)

    expect((await post({ slug: "demo", spa: true })).status).toBe(200)
    const spa = await site("/demo/deep/link")
    expect(spa.status).toBe(200)
    expect(await spa.text()).toContain("ok")

    await putFile("sites/demo/404.html", "custom-not-found")
    await post({ slug: "demo", spa: false })
    const custom = await site("/demo/missing-page")
    expect(custom.status).toBe(404)
    expect(await custom.text()).toBe("custom-not-found")

    const plain = await site("/demo/index.html")
    expect(plain.headers.get("Content-Disposition")).toBeNull()
    expect(plain.headers.get("X-Content-Type-Options")).toBe("nosniff")

    await putFile("sites/demo/.davflare-manifest.json", "{}")
    expect((await site("/demo/.davflare-manifest.json")).status).toBe(404)
    expect((await site("/demo/x", { method: "POST" })).status).toBe(405)
  })

  it("lists sites with stats, rejects bad input and unauthorized callers", async () => {
    await putFile("sites/demo/index.html", "a")
    await putFile("sites/demo/404.html", "b")
    const list = (await (await api("/api/sites?stats=1")).json()) as {
      sites: {
        slug: string
        spa: boolean
        kind: string
        stats: { objects: number }
      }[]
    }
    expect(list.sites).toEqual([
      expect.objectContaining({
        slug: "demo",
        spa: false,
        kind: "static",
        stats: expect.objectContaining({ objects: 2 }),
      }),
    ])
    expect((await post({ slug: "Bad_Slug", spa: true })).status).toBe(400)
    expect((await post({ slug: "nosuchsite", spa: true })).status).toBe(404)
    const wrong = await call("/api/sites", {
      headers: { Authorization: basicHeader("admin", "wrong") },
    })
    expect(wrong.status).toBe(401)
  })

  it("delete keeps the config (redeploy keeps SPA) and purge removes everything", async () => {
    await putFile("sites/demo/index.html", "<h1>ok</h1>")
    await post({ slug: "demo", spa: true })
    expect(
      await (await api("/api/sites?slug=demo", { method: "DELETE" })).json()
    ).toEqual({ slug: "demo", deleted: 1 })
    await putFile("sites/demo/index.html", "<h1>again</h1>")
    expect((await site("/demo/missing")).status).toBe(200)

    expect(
      (await api("/api/sites?slug=demo&purge=1", { method: "DELETE" })).status
    ).toBe(200)
    expect((await site("/demo/index.html")).status).toBe(404)
    expect(await env.BUCKET.head(`${R2_KEYS.siteConfigs}demo.json`)).toBeNull()
    const list = (await (await api("/api/sites")).json()) as {
      sites: unknown[]
    }
    expect(list.sites).toHaveLength(0)
  })
})

describe("sites: generated publishes", () => {
  useFreshState()

  it("public directory: plan/copy/finish, active files download, index renders", async () => {
    await putDir("pub")
    await putFile("pub/evil.html", "<script>alert(1)</script>")
    await putFile("pub/evil.svg", "<svg onload=alert(1)/>")
    await putFile("pub/notes.txt", "hello")
    const plan = (await (
      await post({
        slug: "dir1",
        dir: { phase: "plan", source: "pub", lang: "en" },
      })
    ).json()) as {
      planId: string
      files: string[]
    }
    expect(plan.files).toEqual(["evil.html", "evil.svg", "notes.txt"])
    expect(
      (
        await post({
          slug: "dir1",
          dir: { phase: "finish", planId: plan.planId },
        })
      ).status
    ).toBe(409)
    await post({
      slug: "dir1",
      dir: { phase: "copy", planId: plan.planId, files: plan.files },
    })
    expect(
      (
        await post({
          slug: "dir1",
          dir: { phase: "finish", planId: plan.planId },
        })
      ).status
    ).toBe(200)

    const html = await site("/dir1/evil.html")
    expect(html.headers.get("Content-Disposition")).toContain("attachment")
    expect(html.headers.get("Content-Security-Policy")).toBe("sandbox")
    const svg = await site("/dir1/evil.svg")
    expect(svg.headers.get("CDN-Cache-Control")).toBe("no-store")
    expect(svg.headers.get("ETag")).toContain("-dl")
    const index = await site("/dir1/")
    expect(index.headers.get("Content-Disposition")).toBeNull()
    expect(await index.text()).toContain("notes.txt")
    expect((await site("/dir1/.davflare-manifest.json")).status).toBe(404)
  })

  it("album publishes web renditions, keeps originals private and skips unrenderable HEIC", async () => {
    const jpg = await putFile("photos/beach.jpg", new Uint8Array(500).fill(1))
    const heic = await putFile("photos/raw.heic", new Uint8Array(300).fill(2))
    await putFile("photos/lost.heic", new Uint8Array(300).fill(3))
    for (const object of [jpg, heic]) {
      await seedRendition(object.etag, "grid", 400, 300)
      await seedRendition(object.etag, "view", 1600, 1200)
    }
    const res = (await (
      await post({
        slug: "trip",
        album: {
          lang: "en",
          title: "Trip",
          files: ["photos/beach.jpg", "photos/raw.heic", "photos/lost.heic"],
        },
      })
    ).json()) as { copied: number; skipped: number }
    expect(res).toMatchObject({ copied: 2, skipped: 1 })
    expect(await env.BUCKET.head("sites/trip/photos/beach.webp")).not.toBeNull()
    expect(await env.BUCKET.head("sites/trip/thumbs/beach.webp")).not.toBeNull()
    expect(await env.BUCKET.head("sites/trip/originals/beach.jpg")).toBeNull()
    const page = await (await site("/trip/")).text()
    expect(page).toContain("--ar:1.3333")
    expect(page).toMatch(/thumbs\/beach\.webp\?v=/)

    // Versioned rendition: immutable.
    const version = page.match(/thumbs\/beach\.webp\?v=([^"&]+)/)![1]!
    const asset = await site(`/trip/thumbs/beach.webp?v=${version}`)
    expect(asset.headers.get("Cache-Control")).toContain("immutable")
    expect(asset.headers.get("Content-Type")).toBe("image/webp")

    // Republish with a single photo cleans the stale renditions up.
    await post({
      slug: "trip",
      album: { files: ["photos/beach.jpg"], includeOriginals: true },
    })
    expect(await env.BUCKET.head("sites/trip/photos/raw.webp")).toBeNull()
    expect(
      await env.BUCKET.head("sites/trip/originals/beach.jpg")
    ).not.toBeNull()
  })

  it("album without renditions falls back to originals; a user index goes to the trash", async () => {
    await putFile("pics/a.png", new Uint8Array(40).fill(4))
    await putFile("sites/gal/index.html", "<p>mine</p>")
    expect(
      (await post({ slug: "gal", album: { files: ["pics/a.png"] } })).status
    ).toBe(200)
    expect(await env.BUCKET.head("sites/gal/originals/a.png")).not.toBeNull()
    const trash = await env.BUCKET.list({ prefix: R2_KEYS.trash })
    expect(
      trash.objects.some((object) => object.key.endsWith("index.html"))
    ).toBe(true)
    expect(await (await site("/gal/")).text()).toContain("originals/a.png")
  })

  it("downloads stream a SHA-256 per file and render release notes safely", async () => {
    const bytes = new TextEncoder().encode("binary payload")
    await putFile("rel/app.zip", bytes)
    await putFile("rel/README.md", "# v1\n[docs](https://example.com/?a=1&b=2)")
    expect(
      (
        await post({
          slug: "dl",
          downloads: {
            title: "App",
            files: ["rel/app.zip"],
            readmeKey: "rel/README.md",
          },
        })
      ).status
    ).toBe(200)
    const page = await (await site("/dl/")).text()
    expect(page).toContain(await sha256Hex(bytes))
    expect(page).toContain('href="https://example.com/?a=1&amp;b=2"')
    expect((await site("/dl/app.zip")).headers.get("Content-Type")).toBe(
      "application/zip"
    )
  })

  it("podcast serves the RSS feed inline with absolute enclosure URLs", async () => {
    await putFile("pod/ep1.mp3", new Uint8Array(64))
    const res = (await (
      await post({
        slug: "cast",
        podcast: { title: "Cast", files: ["pod/ep1.mp3"] },
      })
    ).json()) as { feed: string }
    expect(res.feed).toBe("feed.xml")
    const feed = await site("/cast/feed.xml")
    expect(feed.headers.get("Content-Disposition")).toBeNull()
    expect(await feed.text()).toContain('url="https://sites.test/cast/ep1.mp3"')
  })

  it("bookshelf takes the cover from the v1 thumbnail; nav validates links", async () => {
    const digest = "c".repeat(40)
    await env.BUCKET.put(
      `${R2_KEYS.thumbnailsV1}${digest}.png`,
      new Uint8Array(8)
    )
    await putFile("books/guide.pdf", new Uint8Array(64), {
      customMetadata: { thumbnail: digest },
    })
    expect(
      (await post({ slug: "shelf", bookshelf: { files: ["books/guide.pdf"] } }))
        .status
    ).toBe(200)
    expect(
      await env.BUCKET.head("sites/shelf/covers/guide.pdf.png")
    ).not.toBeNull()

    expect((await post({ slug: "links", nav: { groups: [] } })).status).toBe(
      400
    )
    const nav = await post({
      slug: "links",
      nav: {
        title: "Links",
        groups: [
          {
            name: "Dev",
            links: [
              { title: "x", href: "javascript:alert(1)" },
              { title: "CF", href: "https://cloudflare.com" },
            ],
          },
        ],
      },
    })
    expect(await nav.json()).toMatchObject({ kind: "nav", count: 2 })
    // The pre-flight knows a nav page, so the dialog can tell a republish from a takeover.
    expect(await (await api("/api/sites?check=links")).json()).toMatchObject({
      exists: true,
      kind: "nav",
    })
    const page = await (await site("/links/")).text()
    expect(page).not.toContain("javascript:")
    expect(page).toContain("https://cloudflare.com")
  })

  it("folder publish turns a generated site back into a plain one", async () => {
    await putFile("pub/a.txt", "a")
    const plan = (await (
      await post({ slug: "s1", dir: { phase: "plan", source: "pub" } })
    ).json()) as { planId: string; files: string[] }
    await post({
      slug: "s1",
      dir: { phase: "copy", planId: plan.planId, files: plan.files },
    })
    await post({ slug: "s1", dir: { phase: "finish", planId: plan.planId } })
    await putFile("web/index.html", "<h1>plain</h1>")
    await putFile("web/app.js", "console.log(1)")
    const res = (await (await post({ slug: "s1", source: "web" })).json()) as {
      copied: number
    }
    expect(res.copied).toBe(2)
    expect(await env.BUCKET.head("sites/s1/.davflare-manifest.json")).toBeNull()
    expect(await env.BUCKET.head("sites/s1/a.txt")).toBeNull()
    expect(
      (await site("/s1/app.js")).headers.get("Content-Disposition")
    ).toBeNull()
    expect(
      (await (await api("/api/sites?check=s1")).json()) as {
        kind: string
        source: string
      }
    ).toMatchObject({ kind: "static", source: "web" })
  })
})

describe("sites: access", () => {
  useFreshState()

  it("password protects with PBKDF2 and still accepts legacy SHA-256 hashes", async () => {
    await putFile("sites/p/index.html", "secret")
    await post({ slug: "p", password: "hunter2" })
    const stored = JSON.parse(
      await (await env.BUCKET.get(`${R2_KEYS.siteConfigs}p.json`))!.text()
    ) as { passwordHash: string }
    expect(stored.passwordHash.startsWith("pbkdf2-sha256$")).toBe(true)
    const locked = await site("/p/index.html")
    expect(locked.status).toBe(401)
    expect(locked.headers.get("WWW-Authenticate")).toContain("Basic")
    expect(
      (
        await site("/p/index.html", {
          headers: { Authorization: basicHeader("anyone", "hunter2") },
        })
      ).status
    ).toBe(200)

    await env.BUCKET.put(
      `${R2_KEYS.siteConfigs}legacy.json`,
      JSON.stringify({ slug: "legacy", passwordHash: await sha256Hex("old") })
    )
    await putFile("sites/legacy/index.html", "x")
    expect(
      (
        await site("/legacy/index.html", {
          headers: { Authorization: basicHeader("u", "old") },
        })
      ).status
    ).toBe(200)
    expect(
      (
        await site("/legacy/index.html", {
          headers: { Authorization: basicHeader("u", "nope") },
        })
      ).status
    ).toBe(401)
  })

  it("custom domains: never the drive host or SITES_HOST, one slug each, served at /", async () => {
    await putFile("sites/blog/index.html", "<h1>blog</h1>")
    await putFile("sites/other/index.html", "x")
    expect((await post({ slug: "blog", hostname: "drive.test" })).status).toBe(
      400
    )
    expect((await post({ slug: "blog", hostname: "sites.test" })).status).toBe(
      400
    )
    expect(
      (await post({ slug: "blog", hostname: "blog.example.com" })).status
    ).toBe(200)
    expect(
      (await post({ slug: "other", hostname: "blog.example.com" })).status
    ).toBe(409)
    expect(await (await call("https://blog.example.com/")).text()).toContain(
      "blog"
    )
  })

  it("feature flag off hides sites but not the API listing", async () => {
    await putFile("sites/demo/index.html", "x")
    await env.BUCKET.put(R2_KEYS.config, JSON.stringify({ sites: false }))
    expect((await site("/demo/index.html")).status).toBe(404)
    expect((await post({ slug: "demo", source: "anything" })).status).toBe(404)
    expect((await api("/api/sites")).status).toBe(200)
  })
})
