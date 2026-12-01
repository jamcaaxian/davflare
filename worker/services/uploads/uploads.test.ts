import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { META, R2_KEYS } from "@shared/constants"
import { HttpError } from "../../core/http"
import { useFreshState } from "../../test/helpers"
import {
  abortMultipart,
  completeMultipart,
  createMultipart,
  putFile,
  uploadPart,
} from "./index"

const DIGEST = "a".repeat(40)

function streamOf(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
}

describe("uploads service", () => {
  useFreshState()

  it("writes a file with parents, mtime and a v1 thumbnail ref", async () => {
    const object = await putFile(env, {
      key: "a/b/c.txt",
      body: "hello",
      contentType: "text/plain",
      mtime: 1_700_000_000_000,
      thumbnail: DIGEST,
    })
    expect(object.size).toBe(5)
    expect(object.customMetadata?.[META.mtime]).toBe("1700000000000")
    expect((await env.BUCKET.head("a"))?.httpMetadata?.contentType).toBe(
      "application/x-directory"
    )
    expect(await env.BUCKET.head("a/b")).not.toBeNull()
    expect(
      await env.BUCKET.head(`${R2_KEYS.thumbnailRefsV1}${DIGEST}/a/b/c.txt`)
    ).not.toBeNull()
  })

  it("streams a body with a declared length", async () => {
    const bytes = new TextEncoder().encode("streamed body")
    await putFile(env, {
      key: "s.bin",
      body: streamOf([bytes]),
      size: bytes.byteLength,
    })
    expect(await (await env.BUCKET.get("s.bin"))?.text()).toBe("streamed body")
  })

  it("chunks a large stream of unknown length into a multipart upload", async () => {
    const chunk = new Uint8Array(3 * 1024 * 1024).fill(7)
    const total = chunk.byteLength * 6 // 18 MiB → 3 parts of 8 MiB, 8 MiB, 2 MiB
    const object = await putFile(env, {
      key: "big.bin",
      body: streamOf(Array.from({ length: 6 }, () => chunk)),
    })
    expect(object.size).toBe(total)
    const stored = await env.BUCKET.get("big.bin")
    expect(stored?.size).toBe(total)
  })

  it("keeps small unknown-length streams as one object", async () => {
    await putFile(env, {
      key: "small.txt",
      body: streamOf([new TextEncoder().encode("tiny")]),
    })
    expect(await (await env.BUCKET.get("small.txt"))?.text()).toBe("tiny")
  })

  it("rejects a failed precondition with 412", async () => {
    await putFile(env, { key: "p.txt", body: "v1" })
    await expect(
      putFile(env, {
        key: "p.txt",
        body: "v2",
        onlyIf: { etagMatches: "not-the-etag" },
      })
    ).rejects.toMatchObject({ status: 412 })
    await expect(
      putFile(env, {
        key: "p.txt",
        body: streamOf([new Uint8Array([1])]),
        onlyIf: { etagMatches: "nope" },
      })
    ).rejects.toBeInstanceOf(HttpError)
    expect(await (await env.BUCKET.get("p.txt"))?.text()).toBe("v1")
  })

  it("runs the multipart flow and attaches metadata at completion", async () => {
    const { key, uploadId } = await createMultipart(env, {
      key: "m/movie.mov",
      mtime: 42,
      thumbnail: DIGEST,
    })
    const part1 = await uploadPart(env, {
      key,
      uploadId,
      partNumber: 1,
      body: new Uint8Array(5 * 1024 * 1024).fill(1),
    })
    const part2 = await uploadPart(env, {
      key,
      uploadId,
      partNumber: 2,
      body: new Uint8Array([9, 9]),
    })
    const object = await completeMultipart(env, {
      key,
      uploadId,
      parts: [part2, part1],
    })
    expect(object.size).toBe(5 * 1024 * 1024 + 2)
    expect(object.customMetadata?.[META.mtime]).toBe("42")
    expect(await env.BUCKET.head("m")).not.toBeNull()
    expect(
      await env.BUCKET.head(`${R2_KEYS.thumbnailRefsV1}${DIGEST}/m/movie.mov`)
    ).not.toBeNull()
  })

  it("maps unknown upload ids to 404", async () => {
    const { key, uploadId } = await createMultipart(env, { key: "x.bin" })
    await abortMultipart(env, { key, uploadId })
    await expect(
      uploadPart(env, {
        key,
        uploadId,
        partNumber: 1,
        body: new Uint8Array([1]),
      })
    ).rejects.toMatchObject({ status: 404, code: "upload_not_found" })
  })
})
