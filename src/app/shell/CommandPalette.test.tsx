import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CONFIG, ME, renderApp, USAGE } from "@/test/app-harness"
import { routeFetch } from "@/test/render-providers"

afterEach(() => vi.unstubAllGlobals())

describe("⌘K palette", () => {
  it("opens from the shortcut (its code loads on demand) and lists file matches without 'No results'", async () => {
    routeFetch({
      "GET /api/auth/me": { json: ME },
      "GET /api/config": { json: CONFIG },
      "GET /api/usage": { json: USAGE },
      "GET /api/list": { json: { items: [] } },
      "GET /api/search": {
        json: {
          items: [
            {
              key: "notes/zebra-plan.txt",
              size: 12,
              uploaded: "2026-11-06T10:00:00Z",
              contentType: "text/plain",
              thumbnail: "",
            },
          ],
          hasMore: false,
        },
      },
    })
    renderApp("/files")
    const user = userEvent.setup()
    await screen.findAllByText("Files")

    await user.keyboard("{Control>}k{/Control}")
    const dialog = await screen.findByRole("dialog")
    await user.type(within(dialog).getByRole("combobox"), "zebra")

    expect(
      await within(dialog).findByRole("option", { name: /zebra-plan\.txt/ })
    ).toBeVisible()
    await waitFor(() =>
      expect(within(dialog).queryByText("No results")).not.toBeInTheDocument()
    )
  })
})
