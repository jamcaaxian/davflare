import type { ListItem } from "@shared/api"
import { describe, expect, it } from "vitest"

import {
  coverImageRect,
  fitImageRect,
  frameStyle,
  intersect,
  isOnScreen,
} from "./flight"
import { renderMarkdown, sanitizeHtml } from "./markdown"
import {
  imageSources,
  needsOriginal,
  SMALL_ORIGINAL_BYTES,
  viewRenditionSize,
} from "./sources"
import { decodeText, lineCount } from "./text-file"
import {
  actualSizeScale,
  clampTransform,
  doubleTapScale,
  maxZoomScale,
  panBounds,
  rubberBand,
  zoomAtPoint,
} from "./zoom-math"

function item(overrides: Partial<ListItem> = {}): ListItem {
  return {
    key: "Photos/a.jpg",
    name: "a.jpg",
    size: 8 * 1024 * 1024,
    isDir: false,
    uploaded: "2026-01-01T00:00:00Z",
    updated: "2026-01-01T00:00:00Z",
    etag: '"0123456789abcdef"',
    contentType: "image/jpeg",
    ...overrides,
  }
}

describe("zoom bounds", () => {
  const content = { width: 800, height: 600 }
  const viewport = { width: 1000, height: 700 }

  it("allows no panning while the content fits and half the overflow once it does not", () => {
    expect(panBounds(content, viewport, 1)).toEqual({ x: 0, y: 0 })
    expect(panBounds(content, viewport, 2)).toEqual({ x: 300, y: 250 })
  })

  it("clamps translations into the bounds", () => {
    expect(
      clampTransform({ scale: 2, x: 900, y: -900 }, content, viewport)
    ).toEqual({ scale: 2, x: 300, y: -250 })
    expect(
      clampTransform({ scale: 1, x: 40, y: 40 }, content, viewport)
    ).toEqual({ scale: 1, x: 0, y: 0 })
  })

  it("keeps the point under the cursor fixed while zooming", () => {
    const limits = { content, viewport, maxScale: 8 }
    const point = { x: 100, y: -50 }
    const next = zoomAtPoint({ scale: 1, x: 0, y: 0 }, 2, point, limits)
    // Content point under the cursor before: (100, -50); after: x + scale * u must equal the cursor.
    expect(next.scale).toBe(2)
    expect(next.x + 2 * 100).toBeCloseTo(point.x)
    expect(next.y + 2 * -50).toBeCloseTo(point.y)
  })

  it("never zooms below fit or past the maximum, and re-clamps at the edges", () => {
    const limits = { content, viewport, maxScale: 3 }
    expect(
      zoomAtPoint({ scale: 2, x: 0, y: 0 }, 0.2, { x: 0, y: 0 }, limits)
    ).toEqual({ scale: 1, x: 0, y: 0 })
    expect(
      zoomAtPoint({ scale: 1, x: 0, y: 0 }, 10, { x: 0, y: 0 }, limits).scale
    ).toBe(3)
    const edge = zoomAtPoint(
      { scale: 1, x: 0, y: 0 },
      3,
      { x: 500, y: 350 },
      limits
    )
    const b = panBounds(content, viewport, 3)
    expect(Math.abs(edge.x)).toBeLessThanOrEqual(b.x)
    expect(Math.abs(edge.y)).toBeLessThanOrEqual(b.y)
  })

  it("rubber-bands past the limit", () => {
    expect(rubberBand(50, 100)).toBe(50)
    expect(rubberBand(200, 100)).toBeCloseTo(135)
    expect(rubberBand(-200, 100)).toBeCloseTo(-135)
  })

  it("derives zoom limits from the original's pixels", () => {
    const fit = { width: 1000, height: 750 }
    expect(actualSizeScale(fit, { width: 4000, height: 3000 })).toBe(4)
    expect(maxZoomScale(fit, { width: 4000, height: 3000 })).toBe(8)
    expect(maxZoomScale(fit, { width: 800, height: 600 })).toBe(4)
    expect(maxZoomScale(fit, { width: 40000, height: 30000 })).toBe(16)
    expect(doubleTapScale(fit, { width: 3000, height: 2250 }, 8)).toBe(3)
    expect(doubleTapScale(fit, { width: 9000, height: 6750 }, 16)).toBe(2.5)
    expect(doubleTapScale(fit, null, 2)).toBe(2)
  })
})

describe("image sources", () => {
  it("shows the grid thumbnail, then the view rendition, keeping the original for zoom", () => {
    const sources = imageSources(item())
    expect(sources.grid).toBe("/api/thumbs/0123456789abcdef/grid")
    expect(sources.view).toBe("/api/thumbs/0123456789abcdef/view")
    expect(sources.original).toBe("/webdav/Photos/a.jpg")
    expect(sources.convert).toBe(false)
  })

  it("goes straight to the original for small, animated and vector images", () => {
    expect(
      imageSources(item({ size: SMALL_ORIGINAL_BYTES - 1 })).view
    ).toBeNull()
    expect(
      imageSources(
        item({ name: "a.gif", key: "a.gif", contentType: "image/gif" })
      ).view
    ).toBeNull()
    const svg = imageSources(
      item({ name: "logo.svg", key: "logo.svg", contentType: "image/svg+xml" })
    )
    expect(svg.view).toBeNull()
    expect(svg.grid).toBeNull()
  })

  it("marks HEIC for conversion outside Safari", () => {
    const heic = imageSources(
      item({
        name: "IMG_1.HEIC",
        key: "IMG_1.HEIC",
        contentType: "image/heic",
        size: 900_000,
      })
    )
    expect(heic.convert).toBe(true)
    // A small HEIC still uses the view rendition: the original would need converting first.
    expect(heic.view).not.toBeNull()
  })

  it("asks for the original only when the rendition would be stretched", () => {
    const fit = { width: 1200, height: 800 }
    const shown = { width: 1920, height: 1280 }
    expect(needsOriginal({ fit, scale: 1, dpr: 2, shown })).toBe(false) // 2400 device px ≤ 1920 × 1.5
    expect(needsOriginal({ fit, scale: 1.3, dpr: 2, shown })).toBe(true)
    expect(needsOriginal({ fit, scale: 2, dpr: 1, shown })).toBe(false)
    expect(needsOriginal({ fit, scale: 1, dpr: 1, shown: null })).toBe(false)
    expect(needsOriginal({ fit, scale: 1.5, dpr: 1, shown: null })).toBe(true)
    expect(viewRenditionSize({ width: 4000, height: 3000 })).toEqual({
      width: 1920,
      height: 1440,
    })
    expect(viewRenditionSize({ width: 800, height: 600 })).toEqual({
      width: 800,
      height: 600,
    })
  })
})

describe("shared-element geometry", () => {
  it("finds the whole image behind an object-cover tile", () => {
    // A 3:2 photo in a square tile: the full image is wider than the tile, centred.
    expect(
      coverImageRect({ x: 100, y: 100, width: 200, height: 200 }, 1.5)
    ).toEqual({ x: 50, y: 100, width: 300, height: 200 })
    expect(coverImageRect({ x: 0, y: 0, width: 300, height: 100 }, 1)).toEqual({
      x: 0,
      y: -100,
      width: 300,
      height: 300,
    })
  })

  it("fits the image in the stage", () => {
    expect(fitImageRect({ x: 0, y: 0, width: 1000, height: 1000 }, 2)).toEqual({
      x: 0,
      y: 250,
      width: 1000,
      height: 500,
    })
  })

  it("turns a frame into a transform plus a clip in the element's own units", () => {
    const style = frameStyle(
      {
        image: { x: 50, y: 100, width: 300, height: 200 },
        clip: { x: 100, y: 100, width: 200, height: 200 },
        radius: 10,
      },
      { width: 600, height: 400 }
    )
    expect(style.transform).toBe("translate3d(50px, 100px, 0) scale(0.5)")
    expect(style.clipPath).toBe("inset(0px 100px 0px 100px round 20px)")
  })

  it("only flies back to tiles that are on screen", () => {
    const viewport = { width: 1000, height: 800 }
    expect(
      isOnScreen({ x: 10, y: 10, width: 100, height: 100 }, viewport)
    ).toBe(true)
    expect(
      isOnScreen({ x: 10, y: 760, width: 100, height: 100 }, viewport)
    ).toBe(false)
    expect(
      isOnScreen({ x: 10, y: -2000, width: 100, height: 100 }, viewport)
    ).toBe(false)
    expect(
      intersect(
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 20, y: 20, width: 5, height: 5 }
      )
    ).toBeNull()
  })
})

describe("markdown", () => {
  it("renders Markdown and escapes raw HTML", () => {
    const html = renderMarkdown(
      "# Title\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n**bold**"
    )
    expect(html).toContain("<h1>Title</h1>")
    expect(html).toContain("<strong>bold</strong>")
    expect(html).not.toContain("<script")
    expect(html).not.toMatch(/<img[^>]*onerror/)
  })

  it("drops unsafe links and resolves relative paths", () => {
    const html = renderMarkdown(
      "[x](javascript:alert(1)) [y](https://example.com) ![p](./a%20b.png) [z](#top)",
      {
        resolve: (path) => `/webdav/Docs/${path}`,
      }
    )
    expect(html).not.toMatch(/href="javascript/i)
    expect(html).toContain(
      'href="https://example.com" target="_blank" rel="noopener noreferrer nofollow"'
    )
    expect(html).toContain('src="/webdav/Docs/./a%20b.png"')
    expect(html).toContain('href="#top"')
    expect(html).not.toContain('href="#top" target')
  })

  it("strips anything outside the allowlist", () => {
    const html = sanitizeHtml(
      '<p onclick="x()" style="color:red">hi<iframe src="https://e.com"></iframe><a href="java\tscript:alert(1)">a</a><span>s</span></p><td style="text-align:right">1</td>'
    )
    expect(html).toBe("<p>hi<a>a</a>s</p>1")
    expect(
      sanitizeHtml(
        '<table><tr><td style="text-align:right">1</td></tr></table>'
      )
    ).toContain('style="text-align:right"')
    expect(sanitizeHtml('<img src="data:image/svg+xml;base64,AAAA">')).toBe("")
  })
})

describe("text files", () => {
  it("decodes UTF-8 and UTF-16 with BOMs", () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69]))).toBe(
      "hi"
    )
    expect(
      decodeText(new Uint8Array([0xff, 0xfe, 0x68, 0x00, 0x69, 0x00]))
    ).toBe("hi")
    expect(decodeText(new TextEncoder().encode("你好"))).toBe("你好")
  })

  it("counts lines like an editor", () => {
    expect(lineCount("")).toBe(1)
    expect(lineCount("a\nb")).toBe(2)
    expect(lineCount("a\nb\n")).toBe(3)
  })
})
