import { describe, expect, it } from "vitest"

import { configPatch } from "./SiteSettingsDialog"

const site = { slug: "blog", spa: false, hostname: null as string | null }
const form = { spa: false, password: "", clearPassword: false, hostname: "" }

describe("configPatch", () => {
  it("is null when nothing changed", () =>
    expect(configPatch(site, form)).toBeNull())
  it("sends only what changed", () => {
    expect(configPatch(site, { ...form, spa: true })).toEqual({
      slug: "blog",
      spa: true,
    })
    expect(configPatch(site, { ...form, password: "secret" })).toEqual({
      slug: "blog",
      password: "secret",
    })
  })
  it("clears the password and normalises the domain", () => {
    expect(configPatch(site, { ...form, clearPassword: true })).toEqual({
      slug: "blog",
      password: null,
    })
    expect(
      configPatch(site, { ...form, hostname: " HTTPS://Blog.Example.com/x " })
    ).toEqual({ slug: "blog", hostname: "blog.example.com" })
    expect(
      configPatch(
        { ...site, hostname: "a.example.com" },
        { ...form, hostname: "" }
      )
    ).toEqual({ slug: "blog", hostname: null })
  })
})
