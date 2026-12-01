/**
 * Who may use WebDAV: owner Basic and sessions, per-device tokens (scope, read-only, root),
 * the `webdav` feature flag and public read.
 */
import { describe, expect, it } from "vitest"
import { R2_KEYS } from "@shared/constants"
import {
  basicHeader,
  bucket,
  call,
  createToken,
  login,
  ORIGIN,
  ownerBasic,
  putFile,
  useFreshState,
} from "../test/helpers"

const tokenBasic = (key: string) => basicHeader("my-phone", key)

describe("webdav access", () => {
  useFreshState()

  it("a device token (scope webdav) is a WebDAV password", async () => {
    await putFile("a.txt", "A")
    const { key } = await createToken({ name: "phone", scopes: ["webdav"] })
    const auth = tokenBasic(key)
    expect(
      (await call("/webdav/a.txt", { headers: { Authorization: auth } })).status
    ).toBe(200)
    expect(
      (
        await call("/webdav/b.txt", {
          method: "PUT",
          headers: { Authorization: auth },
          body: "B",
        })
      ).status
    ).toBe(201)
  })

  it("a token without the webdav scope is refused like bad credentials", async () => {
    await putFile("a.txt", "A")
    const { key } = await createToken({ name: "api", scopes: ["api"] })
    const res = await call("/webdav/a.txt", {
      headers: { Authorization: tokenBasic(key) },
    })
    expect(res.status).toBe(401)
    expect(res.headers.get("WWW-Authenticate")).toBe('Basic realm="WebDAV"')
  })

  it("read-only tokens can read and list but not write", async () => {
    await putFile("a.txt", "A")
    const { key } = await createToken({
      name: "frame",
      scopes: ["webdav"],
      readOnly: true,
    })
    const auth = tokenBasic(key)
    expect(
      (await call("/webdav/a.txt", { headers: { Authorization: auth } })).status
    ).toBe(200)
    expect(
      (
        await call("/webdav/", {
          method: "PROPFIND",
          headers: { Authorization: auth, Depth: "1" },
        })
      ).status
    ).toBe(207)
    for (const [method, path] of [
      ["PUT", "/webdav/b.txt"],
      ["DELETE", "/webdav/a.txt"],
      ["MKCOL", "/webdav/d"],
    ] as const) {
      expect(
        (
          await call(path, {
            method,
            headers: { Authorization: auth },
            body: method === "PUT" ? "x" : undefined,
          })
        ).status
      ).toBe(403)
    }
    expect(await bucket().head("a.txt")).not.toBeNull()
  })

  it("root-limited tokens work inside their folder and only see the way there", async () => {
    await putFile("Photos/2024/a.jpg", "A")
    await putFile("Private/secret.txt", "S")
    const { key } = await createToken({
      name: "camera",
      scopes: ["webdav"],
      root: "Photos",
    })
    const auth = tokenBasic(key)
    const root = await (
      await call("/webdav/", {
        method: "PROPFIND",
        headers: { Authorization: auth, Depth: "1" },
      })
    ).text()
    expect(root).toContain("/webdav/Photos/")
    expect(root).not.toContain("Private")
    expect(
      (
        await call("/webdav/Private/secret.txt", {
          headers: { Authorization: auth },
        })
      ).status
    ).toBe(403)
    expect(
      (
        await call("/webdav/Photos/2024/b.jpg", {
          method: "PUT",
          headers: { Authorization: auth },
          body: "B",
        })
      ).status
    ).toBe(201)
    expect(
      (
        await call("/webdav/Private/x.txt", {
          method: "PUT",
          headers: { Authorization: auth },
          body: "x",
        })
      ).status
    ).toBe(403)
    const escape = await call("/webdav/Photos/2024/a.jpg", {
      method: "COPY",
      headers: {
        Authorization: auth,
        Destination: `${ORIGIN}/webdav/Private/a.jpg`,
      },
    })
    expect(escape.status).toBe(403)
  })

  it("the webdav flag hides the surface from clients but not from the web app's session", async () => {
    await putFile("a.txt", "A")
    await bucket().put(R2_KEYS.config, JSON.stringify({ webdav: false }))
    expect(
      (
        await call("/webdav/a.txt", {
          headers: { Authorization: ownerBasic() },
        })
      ).status
    ).toBe(404)
    const cookie = await login()
    expect((await call("/webdav/a.txt", { cookie })).status).toBe(200)
  })

  it("sessions need same-origin requests for writes (CSRF)", async () => {
    const cookie = await login()
    expect(
      (
        await call("/webdav/x.txt", {
          method: "PUT",
          cookie,
          body: "x",
          headers: { Origin: "https://evil.example" },
        })
      ).status
    ).toBe(403)
    expect(
      (
        await call("/webdav/x.txt", {
          method: "PUT",
          cookie,
          body: "x",
          headers: { Origin: ORIGIN },
        })
      ).status
    ).toBe(201)
  })
})
