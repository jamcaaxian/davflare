import { describe, expect, it } from "vitest"
import {
  evaluateIf,
  normalizeLockToken,
  parseIfHeader,
  parseTimeout,
  preservedMetadata,
  readLocks,
  submittedTokens,
  withLocks,
  type LockDetails,
  type LockState,
} from "./locks"

const URL_BASE = new URL("https://drive.test/webdav/a.txt")
const FUTURE = Date.now() + 60_000

function lock(token: string, extra: Partial<LockDetails> = {}): LockDetails {
  return {
    token,
    owner: undefined,
    scope: "exclusive",
    depth: "0",
    timeout: "Second-60",
    expiresAt: FUTURE,
    root: "/webdav/a.txt",
    ...extra,
  }
}

function state(own: LockDetails[] = [], etag = "abc"): LockState {
  return {
    key: "a.txt",
    object: { etag, httpEtag: `"${etag}"` } as R2Object,
    own,
    inherited: [],
  }
}

describe("If header parsing", () => {
  it("parses untagged lists with Not, tokens and entity tags", () => {
    expect(
      parseIfHeader('(<urn:uuid:t1> ["abc"]) (Not <DAV:no-lock>)')
    ).toEqual({
      lists: [
        {
          resource: null,
          conditions: [
            { not: false, kind: "token", value: "urn:uuid:t1" },
            { not: false, kind: "etag", value: '"abc"' },
          ],
        },
        {
          resource: null,
          conditions: [{ not: true, kind: "token", value: "DAV:no-lock" }],
        },
      ],
      bareTokens: [],
    })
  })

  it("parses tagged lists", () => {
    const parsed = parseIfHeader(
      "<http://drive.test/webdav/a.txt> (<urn:uuid:t1>) (Not <DAV:no-lock>)"
    )
    expect(parsed?.lists.map((list) => list.resource)).toEqual([
      "http://drive.test/webdav/a.txt",
      "http://drive.test/webdav/a.txt",
    ])
  })

  it("keeps the bare legacy form as submitted tokens", () => {
    expect(parseIfHeader("<urn:uuid:t1>")).toEqual({
      lists: [],
      bareTokens: ["urn:uuid:t1"],
    })
  })

  it("rejects malformed headers", () => {
    for (const bad of [
      "(<unterminated",
      "()",
      "(junk)",
      "<a> (<b>) (<c>) x",
      "(<a>) <b> (<c>)",
    ]) {
      expect(parseIfHeader(bad)).toBeNull()
    }
  })
})

describe("If header evaluation", () => {
  it("a list is true when every condition holds; the header when any list does", () => {
    const locked = state([lock("t1")])
    const check = (header: string) =>
      evaluateIf(parseIfHeader(header)!, locked, true, URL_BASE)
    expect(check('(<urn:uuid:t1> ["abc"])')).toBe(true)
    expect(check('(<urn:uuid:t1> ["stale"])')).toBe(false)
    expect(check("(<DAV:no-lock>)")).toBe(false)
    expect(check("(<urn:uuid:wrong>) (Not <DAV:no-lock>)")).toBe(true)
    expect(check('(Not <urn:uuid:t1> ["abc"])')).toBe(false)
    expect(check('(<urn:uuid:t1> [W/"abc"])')).toBe(true)
  })

  it("a token for a lock that is gone makes the list false", () => {
    expect(
      evaluateIf(parseIfHeader("(<urn:uuid:old>)")!, state([]), true, URL_BASE)
    ).toBe(false)
  })

  it("tagged lists apply only to the named resource; untagged only to the Request-URI", () => {
    const parsed = parseIfHeader(
      "<http://drive.test/webdav/other.txt> (<DAV:no-lock>)"
    )!
    expect(evaluateIf(parsed, state(), true, URL_BASE)).toBe(true)
    const untagged = parseIfHeader("(<DAV:no-lock>)")!
    expect(evaluateIf(untagged, state(), false, URL_BASE)).toBe(true)
    expect(evaluateIf(untagged, state(), true, URL_BASE)).toBe(false)
  })

  it("the bare form only fails on DAV:no-lock", () => {
    expect(
      evaluateIf(parseIfHeader("<urn:uuid:anything>")!, state(), true, URL_BASE)
    ).toBe(true)
    expect(
      evaluateIf(parseIfHeader("<DAV:no-lock>")!, state(), true, URL_BASE)
    ).toBe(false)
  })

  it("collects submitted tokens from the If header and Lock-Token", () => {
    const request = new Request("https://drive.test/", {
      headers: { "Lock-Token": "<opaquelocktoken:t9>" },
    })
    const tokens = submittedTokens(
      request,
      parseIfHeader('(<urn:uuid:t1>) (Not <DAV:no-lock> ["x"])')
    )
    expect([...tokens].sort()).toEqual(["t1", "t9"])
  })
})

describe("lock records", () => {
  it("normalises tokens and timeouts", () => {
    expect(normalizeLockToken("<urn:uuid:abc>")).toBe("abc")
    expect(normalizeLockToken("opaquelocktoken:def")).toBe("def")
    expect(parseTimeout("Infinite").timeout).toBe("Infinite")
    expect(parseTimeout("Second-120").timeout).toBe("Second-120")
    expect(parseTimeout("garbage").timeout).toBe("Second-3600")
    expect(parseTimeout(`Second-${10 ** 12}`).timeout).toBe(
      `Second-${365 * 24 * 60 * 60}`
    )
  })

  it("reads records first, then legacy single-lock fields, dropping expired locks", () => {
    const records = withLocks({ other: "x" }, [
      lock("t1"),
      lock("gone", { expiresAt: Date.now() - 1 }),
    ])
    expect(readLocks(records).map((entry) => entry.token)).toEqual(["t1"])
    expect(
      readLocks({
        lock_token: "legacy",
        lock_expires_at: String(FUTURE),
        lock_scope: "shared",
      })
    ).toMatchObject([{ token: "legacy", scope: "shared" }])
    expect(
      readLocks({ lock_token: "old", lock_expires_at: String(Date.now() - 1) })
    ).toEqual([])
  })

  it("preservedMetadata keeps dead properties and active locks, normalised", () => {
    const meta = {
      "dead_property:x": "{}",
      lock_token: "legacy",
      lock_expires_at: String(FUTURE),
    }
    const preserved = preservedMetadata(meta)
    expect(preserved["dead_property:x"]).toBe("{}")
    expect(preserved.lock_token).toBeUndefined()
    expect(readLocks(preserved).map((entry) => entry.token)).toEqual(["legacy"])
  })
})
