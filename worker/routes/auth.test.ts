import { describe, expect, it } from "vitest"
import type {
  LoginResponse,
  MeResponse,
  SessionsResponse,
} from "@shared/api/auth"
import { R2_KEYS } from "@shared/constants"
import {
  bucket,
  call,
  freshIp,
  login,
  ORIGIN,
  OWNER,
  ownerBasic,
  seedLegacyToken,
  useFreshState,
} from "../test/helpers"

const JSON_HEADERS = { Accept: "application/json", Origin: ORIGIN }

describe("POST /api/auth/login", () => {
  useFreshState()

  it("sets an HttpOnly session cookie and persists a hashed record", async () => {
    const res = await call("/api/auth/login", {
      method: "POST",
      json: OWNER,
      headers: JSON_HEADERS,
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as LoginResponse
    expect(body.username).toBe("admin")
    expect(body.session.current).toBe(true)
    const cookie = res.headers.get("Set-Cookie")!
    expect(cookie).toMatch(
      /^__Host-df_session=[a-f0-9]{32}\.[A-Za-z0-9_-]{40,}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$/
    )
    const stored = await (await bucket().get(
      `${R2_KEYS.sessions}${body.session.id}.json`
    ))!.json<Record<string, unknown>>()
    expect(stored.secretHash).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(stored)).not.toContain(
      cookie.split(".")[1]!.split(";")[0]
    )
  })

  it("uses the bare cookie name on plain HTTP", async () => {
    const res = await call("http://localhost:5173/api/auth/login", {
      method: "POST",
      json: OWNER,
      headers: { Origin: "http://localhost:5173" },
    })
    expect(res.headers.get("Set-Cookie")).toMatch(
      /^df_session=.*; Max-Age=2592000$/
    )
  })

  it("rejects wrong credentials with a JSON error", async () => {
    const res = await call("/api/auth/login", {
      method: "POST",
      json: { username: "admin", password: "wrong" },
      headers: JSON_HEADERS,
    })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({
      error: {
        code: "invalid_credentials",
        message: "Invalid username or password",
      },
    })
    expect(res.headers.get("WWW-Authenticate")).toBeNull()
  })

  it("rate-limits repeated attempts from one address", async () => {
    const ip = freshIp()
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) {
      const res = await call("/api/auth/login", {
        method: "POST",
        json: { username: "admin", password: "wrong" },
        headers: { ...JSON_HEADERS, "CF-Connecting-IP": ip },
      })
      statuses.push(res.status)
    }
    expect(statuses).toContain(429)
    expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true)
  })
})

describe("session lifecycle", () => {
  useFreshState()

  it("me → sessions → logout", async () => {
    const cookie = await login()
    const me = await call("/api/auth/me", { cookie, headers: JSON_HEADERS })
    expect(me.status).toBe(200)
    const meBody = (await me.json()) as MeResponse
    expect(meBody).toMatchObject({ username: "admin", via: "session" })
    expect(meBody.session?.current).toBe(true)

    const sessions = (await (
      await call("/api/auth/sessions", { cookie })
    ).json()) as SessionsResponse
    expect(sessions.sessions).toHaveLength(1)

    const logout = await call("/api/auth/logout", {
      method: "POST",
      cookie,
      headers: { Origin: ORIGIN },
    })
    expect(logout.status).toBe(204)
    expect(logout.headers.get("Set-Cookie")).toContain("Max-Age=0")

    const after = await call("/api/auth/me", { cookie, headers: JSON_HEADERS })
    expect(after.status).toBe(401)
    // the stale cookie is cleared on the way out
    expect(after.headers.get("Set-Cookie")).toContain("Max-Age=0")
  })

  it("Basic owners can call me without a session", async () => {
    const res = await call("/api/auth/me", {
      headers: { Authorization: ownerBasic() },
    })
    expect(await res.json()).toMatchObject({ via: "basic", session: null })
  })

  it("tokens are not owners", async () => {
    await seedLegacyToken("fd_token_for_me_00001")
    const res = await call("/api/auth/me", {
      headers: { Authorization: "Bearer fd_token_for_me_00001" },
    })
    expect(res.status).toBe(401)
  })

  it("revokes one session or all others", async () => {
    const a = await login()
    const b = await login()
    const c = await login()
    const list = (await (
      await call("/api/auth/sessions", { cookie: a })
    ).json()) as SessionsResponse
    expect(list.sessions).toHaveLength(3)
    const bId = list.sessions.find((session) => b.includes(session.id))!.id

    const revokeB = await call(`/api/auth/sessions/${bId}`, {
      method: "DELETE",
      cookie: a,
      headers: { Origin: ORIGIN },
    })
    expect(revokeB.status).toBe(204)
    expect((await call("/api/auth/me", { cookie: b })).status).toBe(401)
    expect(
      (
        await call(`/api/auth/sessions/${bId}`, {
          method: "DELETE",
          cookie: a,
          headers: { Origin: ORIGIN },
        })
      ).status
    ).toBe(404)

    const others = await call("/api/auth/sessions", {
      method: "DELETE",
      cookie: a,
      headers: { Origin: ORIGIN },
    })
    expect(await others.json()).toEqual({ revoked: 1 })
    expect((await call("/api/auth/me", { cookie: c })).status).toBe(401)
    expect((await call("/api/auth/me", { cookie: a })).status).toBe(200)
  })

  it("slides the expiry when the session was last seen more than a day ago", async () => {
    const cookie = await login()
    const id = cookie.split("=")[1]!.split(".")[0]!
    const key = `${R2_KEYS.sessions}${id}.json`
    const record = await (await bucket().get(key))!.json<
      Record<string, string>
    >()
    const old = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString()
    await bucket().put(key, JSON.stringify({ ...record, lastSeenAt: old }))
    const { clearAllCaches } = await import("../core/cache")
    clearAllCaches()
    const res = await call("/api/auth/me", { cookie })
    expect(res.status).toBe(200)
    expect(res.headers.get("Set-Cookie")).toContain("Max-Age=2592000")
  })
})

describe("CSRF", () => {
  useFreshState()

  it("blocks cookie-authenticated unsafe requests from another origin", async () => {
    const cookie = await login()
    const evil = await call("/api/auth/logout", {
      method: "POST",
      cookie,
      headers: { Origin: "https://evil.example", Accept: "application/json" },
    })
    expect(evil.status).toBe(403)
    expect(await evil.json()).toMatchObject({ error: { code: "csrf" } })

    const noOrigin = await call("/api/auth/logout", { method: "POST", cookie })
    expect(noOrigin.status).toBe(403)

    const viaReferer = await call("/api/auth/logout", {
      method: "POST",
      cookie,
      headers: { Referer: `${ORIGIN}/files/` },
    })
    expect(viaReferer.status).toBe(204)
  })

  it("does not apply to safe methods or non-cookie credentials", async () => {
    const cookie = await login()
    expect(
      (
        await call("/api/auth/me", {
          cookie,
          headers: { Origin: "https://evil.example" },
        })
      ).status
    ).toBe(200)
    const basic = await call("/api/keys", {
      method: "POST",
      json: { name: "script" },
      headers: { Authorization: ownerBasic(), Origin: "https://evil.example" },
    })
    expect(basic.status).toBe(200)
  })
})
