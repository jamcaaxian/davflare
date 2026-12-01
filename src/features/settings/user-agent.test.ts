import { describe, expect, it } from "vitest"

import { deviceLabel, parseUserAgent } from "./user-agent"

const UA = {
  chromeMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  edgeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
  firefoxLinux:
    "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
  chromeAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
  curl: "curl/8.7.1",
}

describe("parseUserAgent", () => {
  it("names the browser and system, Edge before Chrome and Chrome before Safari", () => {
    expect(parseUserAgent(UA.chromeMac)).toEqual({
      browser: "Chrome",
      os: "macOS",
      kind: "desktop",
    })
    expect(parseUserAgent(UA.edgeWindows)).toEqual({
      browser: "Edge",
      os: "Windows",
      kind: "desktop",
    })
    expect(parseUserAgent(UA.firefoxLinux)).toEqual({
      browser: "Firefox",
      os: "Linux",
      kind: "desktop",
    })
    expect(parseUserAgent(UA.safariIphone)).toEqual({
      browser: "Safari",
      os: "iPhone",
      kind: "phone",
    })
  })

  it("tells Android phones from other Linux", () => {
    expect(parseUserAgent(UA.chromeAndroid)).toMatchObject({
      os: "Android",
      kind: "phone",
    })
  })

  it("degrades to unknown", () => {
    expect(parseUserAgent(null)).toEqual({
      browser: null,
      os: null,
      kind: "unknown",
    })
    expect(deviceLabel(parseUserAgent(UA.curl))).toBeNull()
    expect(deviceLabel(parseUserAgent(UA.safariIphone))).toBe("Safari · iPhone")
  })
})
