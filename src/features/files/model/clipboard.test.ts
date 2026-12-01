import { describe, expect, it } from "vitest"
import type { ListItem } from "@shared/api"

import {
  CLIPBOARD_MIME,
  clipboardPayload,
  clipboardText,
  namePastedFiles,
  resolvePaste,
} from "./clipboard"

const ORIGIN = "https://drive.example"

function item(key: string, isDir = false): ListItem {
  return {
    key,
    name: key.split("/").pop()!,
    size: 0,
    isDir,
    uploaded: null,
    updated: null,
    etag: null,
  }
}

function data(entries: Record<string, string>): Pick<DataTransfer, "getData"> {
  return { getData: (type: string) => entries[type] ?? "" }
}

const NOTHING = { op: null, keys: [], directories: [] }

describe("clipboard", () => {
  it("serialises keys, folders and the origin", () => {
    const payload = clipboardPayload(
      "cut",
      [item("a/b.txt"), item("a/c", true)],
      ORIGIN
    )
    expect(payload).toEqual({
      op: "cut",
      keys: ["a/b.txt", "a/c"],
      directories: ["a/c"],
      origin: ORIGIN,
    })
    expect(clipboardText(payload.keys)).toBe("/a/b.txt\n/a/c")
  })

  it("pastes our own payload from the same origin only", () => {
    const payload = clipboardPayload("copy", [item("x.txt")], ORIGIN)
    expect(
      resolvePaste(
        data({ [CLIPBOARD_MIME]: JSON.stringify(payload) }),
        NOTHING,
        ORIGIN
      )
    ).toEqual(payload)
    expect(
      resolvePaste(
        data({ [CLIPBOARD_MIME]: JSON.stringify(payload) }),
        NOTHING,
        "https://other.example"
      )
    ).toBeNull()
  })

  it("rejects malformed payloads instead of throwing", () => {
    expect(
      resolvePaste(data({ [CLIPBOARD_MIME]: "{not json" }), NOTHING, ORIGIN)
    ).toBeNull()
    expect(
      resolvePaste(
        data({ [CLIPBOARD_MIME]: JSON.stringify({ op: "move", keys: ["a"] }) }),
        NOTHING,
        ORIGIN
      )
    ).toBeNull()
    expect(
      resolvePaste(
        data({ [CLIPBOARD_MIME]: JSON.stringify({ op: "copy", keys: [1] }) }),
        NOTHING,
        ORIGIN
      )
    ).toBeNull()
  })

  it("falls back to the in-app copy only while the system clipboard still holds our text", () => {
    const inApp = { op: "cut" as const, keys: ["docs/a.txt"], directories: [] }
    expect(resolvePaste(data({}), inApp, ORIGIN)).toEqual({
      op: "cut",
      keys: ["docs/a.txt"],
      directories: [],
      origin: ORIGIN,
    })
    expect(
      resolvePaste(data({ "text/plain": "/docs/a.txt" }), inApp, ORIGIN)?.keys
    ).toEqual(["docs/a.txt"])
    // Text copied somewhere else since: pasting must not move files.
    expect(
      resolvePaste(data({ "text/plain": "hello" }), inApp, ORIGIN)
    ).toBeNull()
    expect(resolvePaste(data({}), NOTHING, ORIGIN)).toBeNull()
  })

  it("names pasted screenshots and keeps real file names", () => {
    const now = new Date(2026, 10, 7, 14, 3, 22)
    const [shot, kept] = namePastedFiles(
      [
        new File(["a"], "image.png", { type: "image/png" }),
        new File(["b"], "report.pdf", { type: "application/pdf" }),
      ],
      "Pasted image",
      now
    )
    expect(shot.name).toBe("Pasted image 2026-11-07 14.03.22.png")
    expect(shot.type).toBe("image/png")
    expect(kept.name).toBe("report.pdf")
  })
})
