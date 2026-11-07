import { render, screen } from "@testing-library/react"
import { expect, it } from "vitest"
import { Button } from "@/components/ui/button"

it("renders a shadcn button", () => {
  render(<Button>Go</Button>)
  expect(screen.getByRole("button", { name: "Go" })).toBeInTheDocument()
})
