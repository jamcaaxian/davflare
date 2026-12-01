import { screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { item, mockApi, renderApp } from "@/test/app-harness"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("app shell", () => {
  it("renders navigation, breadcrumb, storage and the folder summary", async () => {
    mockApi({
      list: {
        "": [
          item("Photos", true),
          item("Documents", true),
          item("Music", true),
          item("notes.md"),
          item("cv.pdf"),
        ],
      },
    })
    renderApp("/files")

    const nav = await screen.findAllByRole("link", { name: "Photos" })
    expect(nav.length).toBeGreaterThan(0)
    expect(
      screen.getAllByRole("link", { name: "Shared links" }).length
    ).toBeGreaterThan(0)
    expect(
      screen.getAllByRole("link", { name: "Trash" }).length
    ).toBeGreaterThan(0)
    expect(await screen.findByText("3 folders, 2 files")).toBeInTheDocument()
    expect(await screen.findByText("3.2 GB")).toBeInTheDocument()
    expect(screen.getAllByText("All files").length).toBeGreaterThan(0)
  })

  it("shows a retryable error instead of an empty folder when listing fails", async () => {
    mockApi({ list: { "": 500 } })
    renderApp("/files")
    expect(
      await screen.findByText(
        "Couldn't open this folder",
        {},
        { timeout: 4000 }
      )
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Try again" })
    ).toBeInTheDocument()
    expect(screen.queryByText("This folder is empty")).not.toBeInTheDocument()
  })

  it("explains a missing folder", async () => {
    mockApi({ list: {} })
    renderApp("/files/Gone")
    expect(
      await screen.findByText("This folder doesn't exist")
    ).toBeInTheDocument()
    const empty = screen
      .getByText("This folder doesn't exist")
      .closest("[data-slot=empty]") as HTMLElement
    expect(
      within(empty).getByRole("link", { name: "Go to all files" })
    ).toBeInTheDocument()
  })

  it("offers upload in an empty folder", async () => {
    mockApi({ list: { Empty: [] } })
    renderApp("/files/Empty")
    expect(await screen.findByText("This folder is empty")).toBeInTheDocument()
    expect(
      screen.getAllByRole("button", { name: /Upload files/ }).length
    ).toBeGreaterThan(0)
  })
})
