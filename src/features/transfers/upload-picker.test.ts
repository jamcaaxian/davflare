import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const enqueueUploads = vi.hoisted(() => vi.fn(async () => null))
vi.mock("./transfers", () => ({
  transferEngine: { enqueueUploads },
  useTransfersState: vi.fn(),
  openTransfersPanel: vi.fn(),
}))

import { openUploadPicker } from "./index"

const pickers = () =>
  document.body.querySelectorAll<HTMLInputElement>('input[type="file"]')

function choose(input: HTMLInputElement, files: File[]) {
  Object.defineProperty(input, "files", { value: files, configurable: true })
  input.dispatchEvent(new Event("change"))
}

describe("openUploadPicker", () => {
  beforeEach(() => {
    enqueueUploads.mockClear()
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    for (const input of pickers()) input.remove()
  })

  // A detached input can be garbage-collected while the native picker is open; its change event
  // is then lost and the upload silently never starts.
  it("keeps the input in the document until files are chosen", () => {
    openUploadPicker({ folder: "photos" })
    const [input] = pickers()
    expect(input).toBeDefined()
    expect(input!.click).toHaveBeenCalledTimes(1)

    const file = new File(["x"], "a.jpg")
    choose(input!, [file])
    expect(enqueueUploads).toHaveBeenCalledWith({
      folder: "photos",
      files: [file],
      relativePaths: undefined,
    })
    expect(input!.isConnected).toBe(false)
  })

  it("removes the input when the picker is cancelled", () => {
    openUploadPicker({ folder: "" })
    const [input] = pickers()
    input!.dispatchEvent(new Event("cancel"))
    expect(input!.isConnected).toBe(false)
    expect(enqueueUploads).not.toHaveBeenCalled()
  })

  it("a new picker replaces one that never reported back", () => {
    openUploadPicker({ folder: "a" })
    openUploadPicker({ folder: "b", directory: true })
    const inputs = pickers()
    expect(inputs).toHaveLength(1)
    expect(inputs[0]!.webkitdirectory).toBe(true)

    const file = new File(["x"], "c.jpg")
    Object.defineProperty(file, "webkitRelativePath", { value: "trip/c.jpg" })
    choose(inputs[0]!, [file])
    expect(enqueueUploads).toHaveBeenCalledWith({
      folder: "b",
      files: [file],
      relativePaths: ["trip/c.jpg"],
    })
  })
})
