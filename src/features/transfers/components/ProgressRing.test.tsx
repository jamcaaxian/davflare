import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { Button } from "@/components/ui/button"

import { ProgressRing } from "./ProgressRing"

describe("ProgressRing", () => {
  it("keeps its own size inside a button (buttons shrink un-sized SVGs to size-4)", () => {
    const { container } = render(
      <Button size="icon-sm">
        <ProgressRing value={0.4} size={28}>
          <span data-testid="icon" />
        </ProgressRing>
      </Button>
    )
    const ring = container.querySelector("svg")!
    expect(ring.getAttribute("class")).toMatch(/(^|\s)size-full(\s|$)/)
    expect(ring.getAttribute("width")).toBe("28")
    expect(ring.parentElement?.style.width).toBe("28px")
  })
})
