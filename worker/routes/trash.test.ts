import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import type { TrashItem } from "@shared/api/trash"
import { META, R2_KEYS } from "@shared/constants"
import type { Env } from "../env"
import {
  purgeExpiredTrash,
  repairTrash,
  softDelete,
  trashRecordKey,
} from "../services/trash"
import {
  call,
  createToken,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"

const AUTH = { Authorization: ownerBasic() }
const DAY = 86_400_000

const list = async (headers: Record<string, string> = AUTH) =>
  (await (await call("/api/trash", { headers })).json()) as TrashItem[]
const restore = (trashKeys: string[], headers: Record<string, string> = AUTH) =>
  call("/api/trash?action=restore", {
    method: "POST",
    json: { trashKeys },
    headers,
  })
const exists = async (key: string) => (await env.BUCKET.head(key)) !== null

/** A record exactly as the legacy implementation wrote it (no metadata summary, no state). */
async function seedLegacyEntry(
  id: string,
  originalKey: string,
  content = "legacy"
) {
  const name = originalKey.slice(originalKey.lastIndexOf("/") + 1)
  await env.BUCKET.put(`${R2_KEYS.trash}${id}/${name}`, content)
  await env.BUCKET.put(
    trashRecordKey(id),
    JSON.stringify({
      originalKey,
      name,
      deletedAt: new Date(Number(id.split("-")[0])).toISOString(),
      size: content.length,
      virtualDir: false,
      items: [{ source: originalKey, target: `${R2_KEYS.trash}${id}/${name}` }],
    })
  )
}

describe("/api/trash", () => {
  useFreshState()

  it("requires credentials", async () => {
    expect((await call("/api/trash")).status).toBe(401)
    expect(
      (await call("/api/trash", { method: "POST", json: { keys: ["a"] } }))
        .status
    ).toBe(401)
    expect(
      (await call("/api/trash", { method: "DELETE", json: { all: true } }))
        .status
    ).toBe(401)
  })

  it("soft-deletes existing keys and skips missing or internal ones", async () => {
    await putFile("a.txt", "A")
    await putDir("album")
    await putFile("album/1.jpg", "1")
    const res = await call("/api/trash", {
      method: "POST",
      json: {
        keys: ["a.txt", "album/", "missing.txt", "_$flaredrive$/config.json"],
      },
      headers: AUTH,
    })
    const { results } = (await res.json()) as {
      results: Array<{ key: string; id: string }>
    }
    expect(results.map((result) => result.key)).toEqual(["a.txt", "album"])
    expect(await exists("a.txt")).toBe(false)
    expect(await exists("album/1.jpg")).toBe(false)
    expect(
      (
        await call("/api/trash", {
          method: "POST",
          json: { keys: [] },
          headers: AUTH,
        })
      ).status
    ).toBe(400)
    expect(
      (
        await call("/api/trash", {
          method: "POST",
          body: "{",
          headers: { ...AUTH, "Content-Type": "application/json" },
        })
      ).status
    ).toBe(400)
  })

  it("lists v2 and legacy records, flags interrupted moves and skips corrupt ones", async () => {
    await putFile("docs/new.txt", "new")
    const [moved] = await softDelete(env, ["docs/new.txt"])
    const legacyId = `${Date.now() - 1000}-legacy`
    await seedLegacyEntry(legacyId, "old/legacy.txt")
    await env.BUCKET.put(trashRecordKey(`${Date.now()}-corrupt`), "{not json")
    await env.BUCKET.put(`${R2_KEYS.trash}${legacyId}/nested.json`, "{}") // not a record
    const items = await list()
    expect(items.map((item) => item.originalKey).sort()).toEqual([
      "docs/new.txt",
      "old/legacy.txt",
    ])
    const fresh = items.find((item) => item.trashKey === moved!.trashKey)!
    expect(fresh).toMatchObject({ name: "new.txt", size: 3 })
    expect(fresh.pending).toBeUndefined()

    const record = JSON.parse(
      await (await env.BUCKET.get(trashRecordKey(moved!.trashKey)))!.text()
    ) as Record<string, unknown>
    await env.BUCKET.put(
      trashRecordKey(moved!.trashKey),
      JSON.stringify({ ...record, state: "moving" }),
      {
        customMetadata: {
          trash: "1",
          originalKey: "docs%2Fnew.txt",
          name: "new.txt",
          size: "3",
          deletedAt: String(record.deletedAt),
          state: "moving",
        },
      }
    )
    expect(
      (await list()).find((item) => item.trashKey === moved!.trashKey)?.pending
    ).toBe(true)
  })

  it("marks folders, inferring them for records that predate the flag", async () => {
    await putDir("pics")
    await putFile("pics/1.jpg", "1")
    await putFile("note.txt", "n")
    const [folder, file] = await softDelete(env, ["pics", "note.txt"])
    // Legacy records: a file, a zero-byte file, an empty folder (lone marker copy) and a virtual folder.
    await seedLegacyEntry(`${Date.now() - 4000}-file`, "old/file.txt")
    await seedLegacyEntry(`${Date.now() - 3000}-empty`, "old/empty.txt", "")
    const markerId = `${Date.now() - 2000}-marker`
    await seedLegacyEntry(markerId, "old/box", "")
    await env.BUCKET.put(`${R2_KEYS.trash}${markerId}/box`, "", {
      httpMetadata: { contentType: "application/x-directory" },
    })
    const virtualId = `${Date.now() - 1000}-virtual`
    await env.BUCKET.put(`${R2_KEYS.trash}${virtualId}/x.txt`, "x")
    await env.BUCKET.put(
      trashRecordKey(virtualId),
      JSON.stringify({
        originalKey: "old/virtual",
        name: "virtual",
        deletedAt: new Date().toISOString(),
        size: 1,
        virtualDir: true,
        items: [
          {
            source: "old/virtual/x.txt",
            target: `${R2_KEYS.trash}${virtualId}/x.txt`,
          },
        ],
      })
    )
    const byKey = Object.fromEntries(
      (await list()).map((item) => [item.originalKey, item.isDir ?? false])
    )
    expect(byKey).toEqual({
      pics: true,
      "note.txt": false,
      "old/file.txt": false,
      "old/empty.txt": false,
      "old/box": true,
      "old/virtual": true,
    })
    expect(folder && file).toBeTruthy()
  })

  it("restores content, metadata, parents and virtual folders", async () => {
    await putFile("rst/parent/deep/file.txt", "restore-me", {
      customMetadata: { [META.mtime]: "42" },
    })
    const [deep] = await softDelete(env, ["rst/parent/deep"])
    await call("/api/delete?path=rst", { method: "DELETE", headers: AUTH })
    const res = await restore([deep!.trashKey])
    expect(await res.json()).toEqual([
      { trashKey: deep!.trashKey, status: "restored" },
    ])
    expect(
      await (await env.BUCKET.get("rst/parent/deep/file.txt"))?.text()
    ).toBe("restore-me")
    expect(
      (await env.BUCKET.head("rst/parent/deep/file.txt"))?.customMetadata?.[
        META.mtime
      ]
    ).toBe("42")
    expect(await exists("rst")).toBe(true)
    expect(await exists("rst/parent/deep")).toBe(true) // virtual folder gets a marker back
    expect(await exists(trashRecordKey(deep!.trashKey))).toBe(false)
    expect(
      (await env.BUCKET.list({ prefix: `${R2_KEYS.trash}${deep!.trashKey}/` }))
        .objects
    ).toHaveLength(0)
  })

  it("reports conflicts, including a folder that reappeared as a prefix", async () => {
    await putFile("c/a.txt", "1")
    const [file] = await softDelete(env, ["c/a.txt"])
    await putFile("c/a.txt", "again")
    await putDir("box")
    await putFile("box/x.txt")
    const [folder] = await softDelete(env, ["box"])
    await putFile("box/new.txt") // only a child, no marker
    const results = (await (
      await restore([
        file!.trashKey,
        folder!.trashKey,
        "../evil",
        `${Date.now()}-missing`,
      ])
    ).json()) as Array<{ status: string }>
    expect(results.map((result) => result.status)).toEqual([
      "conflict",
      "conflict",
      "error",
      "error",
    ])
    expect(await (await env.BUCKET.get("c/a.txt"))?.text()).toBe("again")
  })

  it("rolls back an interrupted move without touching surviving sources", async () => {
    await putFile("m/a.txt", "source-a")
    await putFile("m/b.txt", "copy-b")
    const id = `${Date.now()}-pending`
    await env.BUCKET.put(`${R2_KEYS.trash}${id}/a.txt`, "stale-a")
    await env.BUCKET.put(`${R2_KEYS.trash}${id}/b.txt`, "copy-b")
    await env.BUCKET.delete("m/b.txt") // b had moved, a had not
    await env.BUCKET.put(
      trashRecordKey(id),
      JSON.stringify({
        originalKey: "m",
        name: "m",
        deletedAt: new Date().toISOString(),
        size: 0,
        virtualDir: true,
        state: "moving",
        items: [
          { source: "m/a.txt", target: `${R2_KEYS.trash}${id}/a.txt` },
          { source: "m/b.txt", target: `${R2_KEYS.trash}${id}/b.txt` },
        ],
      })
    )
    expect(await (await restore([id])).json()).toEqual([
      { trashKey: id, status: "restored" },
    ])
    expect(await (await env.BUCKET.get("m/a.txt"))?.text()).toBe("source-a")
    expect(await (await env.BUCKET.get("m/b.txt"))?.text()).toBe("copy-b")
  })

  it("deletes entries and empties the trash", async () => {
    await putFile("d/1.txt")
    await putFile("d/2.txt")
    const [one, two] = await softDelete(env, ["d/1.txt", "d/2.txt"])
    expect(
      (
        await call("/api/trash", {
          method: "DELETE",
          json: { trashKeys: [one!.trashKey] },
          headers: AUTH,
        })
      ).status
    ).toBe(204)
    expect(await exists(trashRecordKey(one!.trashKey))).toBe(false)
    expect(
      (await env.BUCKET.list({ prefix: `${R2_KEYS.trash}${one!.trashKey}/` }))
        .objects
    ).toHaveLength(0)
    expect(await exists(trashRecordKey(two!.trashKey))).toBe(true)
    expect(
      (
        await call("/api/trash", {
          method: "DELETE",
          json: { all: true },
          headers: AUTH,
        })
      ).status
    ).toBe(204)
    expect(
      (await env.BUCKET.list({ prefix: R2_KEYS.trash })).objects
    ).toHaveLength(0)
    expect(
      (
        await call("/api/trash", {
          method: "DELETE",
          body: "{",
          headers: { ...AUTH, "Content-Type": "application/json" },
        })
      ).status
    ).toBe(400)
  })

  it("keeps rooted tokens to entries inside their root", async () => {
    await putFile("cam/a.jpg")
    await putFile("other/b.jpg")
    const [inside, outside] = await softDelete(env, [
      "cam/a.jpg",
      "other/b.jpg",
    ])
    const { key } = await createToken({ name: "cam", root: "cam" })
    const bearer = { Authorization: `Bearer ${key}` }
    expect((await list(bearer)).map((item) => item.originalKey)).toEqual([
      "cam/a.jpg",
    ])
    const results = (await (
      await restore([outside!.trashKey, inside!.trashKey, "1-gone"], bearer)
    ).json()) as Array<{ status: string; message?: string }>
    expect(results.map((result) => result.status)).toEqual([
      "error",
      "restored",
      "error",
    ])
    // Outside the root an entry does not exist for the token: same answer as a missing one.
    expect(results[0]!.message).toBe(results[2]!.message)
  })
})

describe("trash retention and repair", () => {
  useFreshState()
  const withRetention = (days: string) =>
    ({ ...env, TRASH_RETENTION_DAYS: days }) as Env

  it("purges expired entries lazily on GET", async () => {
    const oldId = `${Date.now() - 40 * DAY}-old`
    await seedLegacyEntry(oldId, "x/old.txt")
    await putFile("x/new.txt")
    await softDelete(env, ["x/new.txt"])
    expect((await list()).map((item) => item.originalKey)).toEqual([
      "x/new.txt",
    ])
    for (
      let attempt = 0;
      attempt < 50 && (await exists(trashRecordKey(oldId)));
      attempt++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    expect(await exists(trashRecordKey(oldId))).toBe(false)
    expect(
      (await env.BUCKET.list({ prefix: `${R2_KEYS.trash}${oldId}/` })).objects
    ).toHaveLength(0)
  })

  it("honours TRASH_RETENTION_DAYS (0 = everything, negative = never, invalid = 30)", async () => {
    const recent = `${Date.now() - DAY}-recent`
    const old = `${Date.now() - 45 * DAY}-old`
    const corrupt = `${Date.now() - 90 * DAY}-corrupt`
    await seedLegacyEntry(recent, "r.txt")
    await seedLegacyEntry(old, "o.txt")
    await env.BUCKET.put(trashRecordKey(corrupt), "{oops")
    expect(await purgeExpiredTrash(withRetention("-1"))).toBe(0)
    expect(await purgeExpiredTrash(withRetention("abc"))).toBe(1)
    expect(await exists(trashRecordKey(old))).toBe(false)
    expect(await exists(trashRecordKey(recent))).toBe(true)
    expect(await purgeExpiredTrash(withRetention("0"))).toBe(1)
    expect(await exists(trashRecordKey(recent))).toBe(false)
    expect(await exists(trashRecordKey(corrupt))).toBe(true) // corrupt records are left alone
  })

  it("sweeps orphaned copies and finishes stale interrupted moves", async () => {
    await env.BUCKET.put(`${R2_KEYS.trash}${Date.now()}-orphan/x.txt`, "x")
    await putFile("s/a.txt", "A")
    const stale = `${Date.now() - 2 * 60 * 60 * 1000}-stale`
    await env.BUCKET.put(
      trashRecordKey(stale),
      JSON.stringify({
        originalKey: "s/a.txt",
        name: "a.txt",
        deletedAt: new Date().toISOString(),
        size: 1,
        virtualDir: false,
        state: "moving",
        items: [
          { source: "s/a.txt", target: `${R2_KEYS.trash}${stale}/a.txt` },
        ],
      }),
      {
        customMetadata: {
          trash: "1",
          originalKey: "s%2Fa.txt",
          name: "a.txt",
          size: "1",
          deletedAt: new Date().toISOString(),
          state: "moving",
        },
      }
    )
    const result = await repairTrash(env)
    expect(result).toEqual({ orphans: 1, finished: 1 })
    expect(
      (await env.BUCKET.list({ prefix: `${R2_KEYS.trash}` })).objects.some(
        (object) => object.key.includes("orphan")
      )
    ).toBe(false)
    expect(await exists("s/a.txt")).toBe(false)
    expect(
      await (await env.BUCKET.get(`${R2_KEYS.trash}${stale}/a.txt`))?.text()
    ).toBe("A")
    const record = JSON.parse(
      await (await env.BUCKET.get(trashRecordKey(stale)))!.text()
    ) as { state?: string }
    expect(record.state).toBeUndefined()
  })
})
