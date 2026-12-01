import type { SitesPostBody } from "@shared/api"
import { describe, expect, it } from "vitest"

import {
  albumBody,
  chunkPages,
  downloadsBody,
  podcastBody,
  runDirPublish,
} from "./publish"
import {
  initialPublishState,
  publishReducer,
  type PublishEvent,
} from "./publish-state"

function harness() {
  const bodies: SitesPostBody[] = []
  const events: PublishEvent<never>[] = []
  let state = initialPublishState<never>()
  const emit = (event: PublishEvent<never>) => {
    events.push(event)
    state = publishReducer(state, event)
  }
  return {
    bodies,
    events,
    emit,
    get state() {
      return state
    },
  }
}

describe("runDirPublish", () => {
  it("plans, copies in batches and finishes", async () => {
    const h = harness()
    const post = (async (body: SitesPostBody) => {
      h.bodies.push(body)
      const phase = body.dir?.phase
      if (phase === "plan")
        return { planId: "p", files: ["a", "b", "c"], batchMax: 2 }
      if (phase === "finish")
        return { slug: "s", kind: "dir", copied: 3, bytes: 3, sitesHost: null }
      return { copied: 1 }
    }) as never
    await runDirPublish({
      slug: "s",
      source: "dir",
      lang: "en",
      title: "T",
      signal: new AbortController().signal,
      emit: h.emit as never,
      post,
    })
    expect(h.bodies.map((b) => b.dir?.phase)).toEqual([
      "plan",
      "copy",
      "copy",
      "finish",
    ])
    expect(h.bodies[1]!.dir).toMatchObject({ files: ["a", "b"] })
    expect(h.state.phase).toBe("done")
  })
  it("fails with the server message and keeps the planned flag", async () => {
    const h = harness()
    const post = (async (body: SitesPostBody) => {
      if (body.dir?.phase === "plan")
        return { planId: "p", files: ["a"], batchMax: 60 }
      throw new Error("boom")
    }) as never
    await runDirPublish({
      slug: "s",
      source: "d",
      lang: "zh",
      title: "",
      signal: new AbortController().signal,
      emit: h.emit as never,
      post,
    })
    expect(h.state).toMatchObject({
      phase: "failed",
      planned: true,
      error: "boom",
    })
  })
  it("stops between batches when canceled", async () => {
    const h = harness()
    const controller = new AbortController()
    const post = (async (body: SitesPostBody) => {
      if (body.dir?.phase === "plan")
        return { planId: "p", files: ["a", "b", "c"], batchMax: 1 }
      controller.abort()
      return { copied: 1 }
    }) as never
    await runDirPublish({
      slug: "s",
      source: "d",
      lang: "en",
      title: "",
      signal: controller.signal,
      emit: h.emit as never,
      post,
    })
    expect(h.state.phase).toBe("canceled")
    expect(h.state.done).toBe(1)
  })
})

describe("body builders", () => {
  const o = { lang: "en" as const, title: "T" }
  it("album carries originals only when asked", () => {
    expect(albumBody("s", ["a.jpg"], o).album).toEqual({
      lang: "en",
      title: "T",
      files: ["a.jpg"],
    })
    expect(
      albumBody("s", ["a.jpg"], { ...o, includeOriginals: true }).album
        ?.includeOriginals
    ).toBe(true)
  })
  it("podcast trims the description and downloads passes the readme", () => {
    expect(
      podcastBody("s", ["a.mp3"], { ...o, description: "  hi " }).podcast
        ?.description
    ).toBe("hi")
    expect(
      downloadsBody("s", ["a.zip"], { ...o, readmeKey: "r.md" }).downloads
        ?.readmeKey
    ).toBe("r.md")
  })
})

describe("chunkPages", () => {
  it("splits by count and by bytes", () => {
    const pages = ["a", "b", "c"].map((name) => ({
      name,
      html: "x".repeat(10),
    }))
    expect(chunkPages(pages, 2).map((b) => b.length)).toEqual([2, 1])
    expect(chunkPages(pages, 10, 15).map((b) => b.length)).toEqual([1, 1, 1])
  })
})
