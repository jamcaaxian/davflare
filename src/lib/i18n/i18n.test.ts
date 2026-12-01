import { describe, expect, it } from "vitest"

import {
  defineMessages,
  interpolate,
  registerCatalog,
  resolveLocale,
  setCurrentLocale,
  translate,
  type MessageKey,
} from "./core"

describe("interpolate", () => {
  it("replaces known placeholders and leaves unknown ones", () => {
    expect(
      interpolate("Hi {name}, {count} new", { name: "Ada", count: 3 })
    ).toBe("Hi Ada, 3 new")
    expect(interpolate("Keep {missing}", { name: "x" })).toBe("Keep {missing}")
    expect(interpolate("No vars")).toBe("No vars")
  })
})

describe("resolveLocale", () => {
  it("follows the browser for 'system'", () => {
    expect(resolveLocale("system", ["zh-TW", "en"])).toBe("zh")
    expect(resolveLocale("system", ["en-GB"])).toBe("en")
    expect(resolveLocale("system", ["fr-FR", "zh-CN"])).toBe("zh")
    expect(resolveLocale("system", ["fr-FR"])).toBe("en")
  })

  it("respects an explicit choice", () => {
    expect(resolveLocale("en", ["zh-CN"])).toBe("en")
    expect(resolveLocale("zh", ["en-US"])).toBe("zh")
  })
})

describe("translate", () => {
  const demo = defineMessages({
    hello: { zh: "你好，{name}", en: "Hello, {name}" },
    files: {
      zh: ({ count }) => `${count} 个文件`,
      en: ({ count }) => `${count} ${Number(count) === 1 ? "file" : "files"}`,
    },
  })
  registerCatalog({ demo })
  const key = (k: string) => k as MessageKey

  it("uses the requested or current locale", () => {
    expect(translate(key("demo.hello"), { name: "Ada" }, "en")).toBe(
      "Hello, Ada"
    )
    setCurrentLocale("zh")
    expect(translate(key("demo.hello"), { name: "Ada" })).toBe("你好，Ada")
  })

  it("supports function messages for plurals", () => {
    expect(translate(key("demo.files"), { count: 1 }, "en")).toBe("1 file")
    expect(translate(key("demo.files"), { count: 4 }, "en")).toBe("4 files")
    expect(translate(key("demo.files"), { count: 4 }, "zh")).toBe("4 个文件")
  })

  it("falls back to the key for unknown messages", () => {
    expect(translate(key("demo.nope"))).toBe("demo.nope")
  })
})
