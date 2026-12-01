import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { META } from "@shared/constants"
import {
  call,
  createToken,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"

const AUTH = { Authorization: ownerBasic() }

function rawUpload(
  folder: string,
  name: string,
  body: BodyInit,
  headers: Record<string, string> = {},
  query = ""
) {
  return call(`/api/upload?path=${encodeURIComponent(folder)}${query}`, {
    method: "POST",
    body,
    headers: { ...AUTH, "X-File-Name": name, ...headers },
  })
}

async function text(key: string): Promise<string | undefined> {
  return (await env.BUCKET.get(key))?.text()
}

describe("single-request upload", () => {
  useFreshState()

  it("stores a raw body with its type and mtime, creating parents", async () => {
    const res = await rawUpload("docs/notes/", "a.txt", "hello", {
      "Content-Type": "text/plain",
      "X-File-Mtime": "1700000000000",
    })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({
      key: "docs/notes/a.txt",
      name: "a.txt",
      size: 5,
      path: "docs/notes/",
      overwritten: false,
    })
    const object = await env.BUCKET.head("docs/notes/a.txt")
    expect(object?.httpMetadata?.contentType).toBe("text/plain")
    expect(object?.customMetadata?.[META.mtime]).toBe("1700000000000")
    expect(await env.BUCKET.head("docs")).not.toBeNull()
  })

  it("accepts a multipart form field `file`", async () => {
    const form = new FormData()
    form.set(
      "file",
      new File(["form body"], "form.txt", { type: "text/plain" })
    )
    const res = await call("/api/upload?path=up/", {
      method: "POST",
      body: form,
      headers: AUTH,
    })
    expect(res.status).toBe(201)
    expect(await text("up/form.txt")).toBe("form body")
  })

  it("streams a body without Content-Length", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("chunk-1 "))
        controller.enqueue(new TextEncoder().encode("chunk-2"))
        controller.close()
      },
    })
    expect((await rawUpload("up/", "streamed.txt", stream)).status).toBe(201)
    expect(await text("up/streamed.txt")).toBe("chunk-1 chunk-2")
    const empty = new ReadableStream<Uint8Array>({
      start: (controller) => controller.close(),
    })
    expect((await rawUpload("up/", "empty.txt", empty)).status).toBe(400)
  })

  it("de-duplicates names unless overwrite=1", async () => {
    await rawUpload("dup/", "a.txt", "1")
    const second = await rawUpload("dup/", "a.txt", "2")
    expect((await second.json()) as { name: string }).toMatchObject({
      name: "a (2).txt",
      overwritten: false,
    })
    const third = await rawUpload("dup/", "a.txt", "3", {}, "&overwrite=1")
    expect(await third.json()).toMatchObject({
      key: "dup/a.txt",
      overwritten: true,
    })
    expect(await text("dup/a.txt")).toBe("3")
  })

  it("never overwrites a folder (marker or prefix-only)", async () => {
    await putDir("f/marker")
    await putFile("f/virtual/x.txt", "x")
    expect(
      (await rawUpload("f/", "marker", "x", {}, "&overwrite=1")).status
    ).toBe(409)
    expect(
      (await rawUpload("f/", "virtual", "x", {}, "&overwrite=1")).status
    ).toBe(409)
  })

  it("rejects empty bodies, missing names, traversal and internal paths", async () => {
    expect((await rawUpload("x/", "a.txt", "")).status).toBe(400)
    const noName = await call("/api/upload?path=x/", {
      method: "POST",
      body: "data",
      headers: AUTH,
    })
    expect(noName.status).toBe(400)
    expect(await noName.text()).toBe("原始请求体上传需要提供 X-File-Name 头")
    expect((await rawUpload("../escape/", "a.txt", "x")).status).toBe(400)
    const internal = await rawUpload("_$flaredrive$/apikeys/", "a.txt", "x")
    expect(internal.status).toBe(400)
    expect(await internal.text()).toBe("禁止写入内部目录")
  })

  it("sanitises names and decodes CLI percent-encoding exactly once", async () => {
    await rawUpload("n/", "dir\\sub\\last.txt", "1")
    expect(await env.BUCKET.head("n/last.txt")).not.toBeNull()
    await rawUpload("n/", encodeURIComponent("中文 名.txt"), "2")
    expect(await env.BUCKET.head("n/中文 名.txt")).not.toBeNull()
    await rawUpload("n/", "%E4%ZZ.txt", "3")
    expect(await env.BUCKET.head("n/%E4%ZZ.txt")).not.toBeNull()
    await rawUpload("n/", "%2e", "4")
    expect(await env.BUCKET.head("n/%2e")).not.toBeNull()
  })

  it("enforces scopes, read-only tokens and roots", async () => {
    expect(
      (
        await call("/api/upload?path=x/", {
          method: "POST",
          body: "x",
          headers: { "X-File-Name": "a" },
        })
      ).status
    ).toBe(401)
    const readOnly = await createToken({ name: "ro", readOnly: true })
    expect(
      (
        await call("/api/upload?path=x/", {
          method: "POST",
          body: "x",
          headers: {
            "X-File-Name": "a",
            Authorization: `Bearer ${readOnly.key}`,
          },
        })
      ).status
    ).toBe(403)
    const rooted = await createToken({ name: "cam", root: "camera" })
    const bearer = {
      "X-File-Name": "a.jpg",
      Authorization: `Bearer ${rooted.key}`,
    }
    expect(
      (
        await call("/api/upload?path=camera/2024/", {
          method: "POST",
          body: "x",
          headers: bearer,
        })
      ).status
    ).toBe(201)
    expect(
      (
        await call("/api/upload?path=elsewhere/", {
          method: "POST",
          body: "x",
          headers: bearer,
        })
      ).status
    ).toBe(403)
  })
})

describe("multipart upload", () => {
  useFreshState()
  const PART = new Uint8Array(5 * 1024 * 1024).fill(1)

  async function create(key: string, headers: Record<string, string> = {}) {
    return call(`/api/upload?uploads&path=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { ...AUTH, ...headers },
    })
  }

  function putPart(
    key: string,
    uploadId: string,
    partNumber: string,
    body: BodyInit | null
  ) {
    return call(
      `/api/upload?path=${encodeURIComponent(key)}&uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}`,
      {
        method: "PUT",
        body,
        headers: AUTH,
      }
    )
  }

  function complete(key: string, uploadId: string, body: unknown) {
    return call(
      `/api/upload?path=${encodeURIComponent(key)}&uploadId=${encodeURIComponent(uploadId)}`,
      {
        method: "POST",
        json: body,
        headers: AUTH,
      }
    )
  }

  it("assembles parts in order and applies the create-time type and mtime", async () => {
    const created = await create("big/movie.mov", {
      "Content-Type": "video/quicktime",
      "X-File-Mtime": "1600000000000",
    })
    expect(created.status).toBe(201)
    const { key, uploadId } = (await created.json()) as {
      key: string
      uploadId: string
    }
    expect(key).toBe("big/movie.mov")
    expect(await env.BUCKET.head("big")).not.toBeNull()
    const one = (await (await putPart(key, uploadId, "1", PART)).json()) as {
      partNumber: number
      etag: string
    }
    const two = (await (await putPart(key, uploadId, "2", "tail")).json()) as {
      partNumber: number
      etag: string
    }
    expect(one.partNumber).toBe(1)
    const done = await complete(key, uploadId, { parts: [one, two] })
    expect(done.status).toBe(200)
    expect(await done.json()).toMatchObject({ key, size: PART.byteLength + 4 })
    const object = await env.BUCKET.head(key)
    expect(object?.httpMetadata?.contentType).toBe("video/quicktime")
    expect(object?.customMetadata?.[META.mtime]).toBe("1600000000000")
  })

  it("validates parts like before", async () => {
    const { key, uploadId } = (await (await create("v/x.bin")).json()) as {
      key: string
      uploadId: string
    }
    for (const parts of [
      [],
      [
        { partNumber: 2, etag: "b" },
        { partNumber: 1, etag: "a" },
      ],
      [
        { partNumber: 1, etag: "a" },
        { partNumber: 1, etag: "a" },
      ],
      [{ partNumber: 0, etag: "a" }],
      [{ partNumber: 10001, etag: "a" }],
      [{ partNumber: 1 }],
    ]) {
      const res = await complete(key, uploadId, { parts })
      expect(res.status).toBe(400)
      expect(await res.text()).toBe("parts 参数不合法")
    }
    const badJson = await call(`/api/upload?path=${key}&uploadId=${uploadId}`, {
      method: "POST",
      body: "{",
      headers: { ...AUTH, "Content-Type": "application/json" },
    })
    expect(badJson.status).toBe(400)
    // a part that was never uploaded fails with R2's message, as a 400
    expect(
      (
        await complete(key, uploadId, {
          parts: [{ partNumber: 1, etag: "nope" }],
        })
      ).status
    ).toBe(400)
  })

  it("validates part requests", async () => {
    const { key, uploadId } = (await (await create("p/x.bin")).json()) as {
      key: string
      uploadId: string
    }
    expect(
      await (
        await call(`/api/upload?path=${key}&partNumber=1`, {
          method: "PUT",
          body: "x",
          headers: AUTH,
        })
      ).text()
    ).toBe("缺少 uploadId")
    expect((await putPart(key, uploadId, "0", "x")).status).toBe(400)
    expect((await putPart(key, uploadId, "10001", "x")).status).toBe(400)
    expect((await putPart(key, uploadId, "abc", "x")).status).toBe(400)
    expect((await putPart(key, "fake", "1", "x")).status).toBe(400)
  })

  it("aborts idempotently", async () => {
    const { key, uploadId } = (await (await create("a/x.bin")).json()) as {
      key: string
      uploadId: string
    }
    const abort = () =>
      call(`/api/upload?path=${key}&uploadId=${uploadId}`, {
        method: "DELETE",
        headers: AUTH,
      })
    expect((await abort()).status).toBe(204)
    expect((await abort()).status).toBe(204)
    expect((await putPart(key, uploadId, "1", "x")).status).toBe(400)
    expect(
      (
        await call(`/api/upload?path=${key}`, {
          method: "DELETE",
          headers: AUTH,
        })
      ).status
    ).toBe(400)
  })

  it("refuses bad paths and existing folders", async () => {
    await putDir("taken")
    expect((await create("taken")).status).toBe(409)
    expect((await create("")).status).toBe(400)
    expect((await create("../x")).status).toBe(400)
    expect(await (await create("_$flaredrive$/x")).text()).toBe(
      "禁止写入内部目录"
    )
  })
})
