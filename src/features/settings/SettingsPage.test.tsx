import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type {
  CreateTokenResponse,
  PasskeySummary,
  SessionSummary,
  TokenSummary,
} from "@shared/api"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CONFIG, ME, renderApp, USAGE } from "@/test/app-harness"
import { routeFetch } from "@/test/render-providers"

vi.mock("@simplewebauthn/browser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@simplewebauthn/browser")>()),
  browserSupportsWebAuthn: () => true,
}))
vi.mock("qrcode", () => ({
  // jsdom has no canvas: encode the payload into the data URL so tests can read what was scanned
  default: {
    toDataURL: async (value: string) =>
      `data:text/plain,${encodeURIComponent(value)}`,
  },
}))

afterEach(() => vi.unstubAllGlobals())

const base = {
  "GET /api/auth/me": { json: ME },
  "GET /api/config": { json: CONFIG },
  "GET /api/usage": { json: USAGE },
}

const token = (over: Partial<TokenSummary>): TokenSummary => ({
  id: "t1",
  name: "Backup script",
  prefix: "fd_ab12cd",
  createdAt: "2026-11-01T00:00:00Z",
  expiresAt: null,
  createdBy: "ada",
  lastUsedAt: null,
  scopes: ["api"],
  readOnly: false,
  root: null,
  kind: "api",
  ...over,
})

describe("Settings → Features", () => {
  it("asks before turning a feature off, then PATCHes", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      ...base,
      "PATCH /api/config": { json: { ...CONFIG, webdav: false } },
    })
    renderApp("/settings/features")
    const toggle = await screen.findByRole("switch", { name: "WebDAV" })
    await waitFor(() => expect(toggle).toBeChecked())
    await user.click(toggle)
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText("Turn off WebDAV?")).toBeInTheDocument()
    expect(api.find("PATCH", "/api/config")).toHaveLength(0)
    await user.click(within(dialog).getByRole("button", { name: "Turn off" }))
    await waitFor(() =>
      expect(api.find("PATCH", "/api/config")[0]?.body).toEqual({
        webdav: false,
      })
    )
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "WebDAV" })).not.toBeChecked()
    )
  })

  it("turns a feature on immediately and rolls back when saving fails", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      ...base,
      "GET /api/config": { json: { ...CONFIG, sites: false } },
      "PATCH /api/config": { status: 500, json: { error: "internal" } },
    })
    renderApp("/settings/features")
    const toggle = await screen.findByRole("switch", { name: "Static sites" })
    await waitFor(() => expect(toggle).not.toBeChecked())
    await user.click(toggle)
    await waitFor(() =>
      expect(api.find("PATCH", "/api/config")[0]?.body).toEqual({ sites: true })
    )
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "Static sites" })
      ).not.toBeChecked()
    )
  })
})

describe("Settings → Access tokens", () => {
  it("lists tokens with their scopes and revokes after confirmation", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      ...base,
      "GET /api/keys": {
        json: [
          token({}),
          token({
            id: "t2",
            name: "iPhone",
            kind: "device",
            scopes: ["webdav"],
            readOnly: true,
            root: "Photos",
          }),
          // the setup check's temporary probe token never shows up
          token({ id: "t3", name: "__setup_probe__" }),
        ],
      },
      "DELETE /api/keys": { status: 204 },
    })
    renderApp("/settings/access")
    expect(await screen.findByText("Backup script")).toBeInTheDocument()
    expect(screen.getByText("iPhone")).toBeInTheDocument()
    expect(screen.queryByText("__setup_probe__")).not.toBeInTheDocument()
    expect(screen.getByText("Read-only")).toBeInTheDocument()
    expect(screen.getByText("/Photos only")).toBeInTheDocument()

    const [revoke] = screen.getAllByRole("button", { name: "Revoke" })
    await user.click(revoke!)
    const dialog = await screen.findByRole("alertdialog")
    expect(
      within(dialog).getByText("Revoke “Backup script”?")
    ).toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "Revoke" }))
    await waitFor(() =>
      expect(api.find("DELETE", "/api/keys")[0]?.search.get("id")).toBe("t1")
    )
    await waitFor(() =>
      expect(screen.queryByText("Backup script")).not.toBeInTheDocument()
    )
  })

  it("creates a WebDAV device password through the wizard and reveals it once", async () => {
    const user = userEvent.setup()
    const created: CreateTokenResponse = {
      ...token({
        id: "t9",
        name: "My iPhone",
        kind: "device",
        scopes: ["webdav"],
      }),
      key: "fd_secretsecretsecret",
    }
    const api = routeFetch({
      ...base,
      "GET /api/keys": { json: [] },
      "POST /api/keys": { json: created },
    })
    renderApp("/settings/webdav")
    await user.click(
      await screen.findByRole("button", { name: "Create a device password" })
    )
    const dialog = await screen.findByRole("dialog")
    // a purpose was preset, so the wizard starts on the details step
    await user.click(
      within(dialog).getByRole("button", { name: "Create token" })
    )
    expect(
      await within(dialog).findByText("Give it a name.")
    ).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText("Name"), "My iPhone")
    await user.click(within(dialog).getByRole("switch"))
    await user.click(
      within(dialog).getByRole("button", { name: "Create token" })
    )

    await waitFor(() => expect(api.find("POST", "/api/keys")).toHaveLength(1))
    expect(api.find("POST", "/api/keys")[0]!.body).toMatchObject({
      name: "My iPhone",
      scopes: ["webdav"],
      kind: "device",
      readOnly: true,
      root: null,
      expiresInHours: null,
    })
    expect(await within(dialog).findByText("Token created")).toBeInTheDocument()
    expect(
      within(dialog).getByText("fd_secretsecretsecret")
    ).toBeInTheDocument()
    expect(within(dialog).getByText(/shown only once/)).toBeInTheDocument()
    const qr = await within(dialog).findByRole("img", { name: "QR code" })
    const payload = decodeURIComponent(qr.getAttribute("src")!.split(",")[1]!)
    expect(payload).toContain("/webdav/")
    expect(payload).toContain("fd_secretsecretsecret")
    await user.click(within(dialog).getByRole("button", { name: "Done" }))
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    )
  })

  it("walks the three purposes when opened without a preset", async () => {
    const user = userEvent.setup()
    routeFetch({ ...base, "GET /api/keys": { json: [] } })
    renderApp("/settings/access")
    await user.click(await screen.findByRole("button", { name: "New token" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText("Scripts & Open API")).toBeInTheDocument()
    expect(within(dialog).getByText("AI assistant")).toBeInTheDocument()
    await user.click(within(dialog).getByText("AI assistant"))
    expect(within(dialog).getByRole("checkbox", { name: /MCP/ })).toBeChecked()
    await user.click(within(dialog).getByRole("button", { name: "Back" }))
    expect(within(dialog).getByText("WebDAV device")).toBeInTheDocument()
    await user.keyboard("{Escape}")
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    )
  })
})

describe("Settings → Sign-in & security", () => {
  const session = (over: Partial<SessionSummary>): SessionSummary => ({
    id: "s1",
    createdAt: "2026-11-01T00:00:00Z",
    lastSeenAt: "2026-11-07T00:00:00Z",
    expiresAt: "2026-12-01T00:00:00Z",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
    ip: "203.0.113.7",
    current: true,
    ...over,
  })
  const passkey: PasskeySummary = {
    id: "pk1",
    name: "MacBook",
    createdAt: "2026-11-02T00:00:00Z",
    lastUsedAt: null,
    deviceType: "multiDevice",
    backedUp: true,
    transports: ["internal"],
  }

  it("marks this device, shows IPs and signs a single session out", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      ...base,
      "GET /api/auth/sessions": {
        json: {
          sessions: [
            session({
              id: "s2",
              current: false,
              ip: "198.51.100.9",
              userAgent:
                "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1",
            }),
            session({}),
          ],
        },
      },
      "GET /api/auth/passkeys": { json: { passkeys: [] } },
      "DELETE /api/auth/sessions/s2": { status: 204 },
    })
    renderApp("/settings/sessions")
    expect(await screen.findByText("This device")).toBeInTheDocument()
    expect(screen.getByText(/203\.0\.113\.7/)).toBeInTheDocument()
    expect(screen.getByText("Safari · iPhone")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Sign out" }))
    const dialog = await screen.findByRole("alertdialog")
    await user.click(within(dialog).getByRole("button", { name: "Sign out" }))
    await waitFor(() =>
      expect(api.find("DELETE", "/api/auth/sessions/s2")).toHaveLength(1)
    )
  })

  it("signs out everywhere else", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      ...base,
      "GET /api/auth/sessions": {
        json: {
          sessions: [session({}), session({ id: "s2", current: false })],
        },
      },
      "GET /api/auth/passkeys": { json: { passkeys: [] } },
      "DELETE /api/auth/sessions": { json: { revoked: 1 } },
    })
    renderApp("/settings/sessions")
    await user.click(
      await screen.findByRole("button", { name: "Sign out everywhere else" })
    )
    const dialog = await screen.findByRole("alertdialog")
    await user.click(
      within(dialog).getByRole("button", { name: "Sign out everywhere else" })
    )
    await waitFor(() =>
      expect(api.find("DELETE", "/api/auth/sessions")).toHaveLength(1)
    )
  })

  it("lists passkeys, renames and deletes them", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      ...base,
      "GET /api/auth/sessions": { json: { sessions: [session({})] } },
      "GET /api/auth/passkeys": { json: { passkeys: [passkey] } },
      "PATCH /api/auth/passkeys/pk1": {
        json: { ...passkey, name: "Work Mac" },
      },
      "DELETE /api/auth/passkeys/pk1": { status: 204 },
    })
    renderApp("/settings/sessions")
    expect(await screen.findByText("MacBook")).toBeInTheDocument()
    expect(screen.getByText("Synced")).toBeInTheDocument()
    expect(screen.getByText(/tied to this domain/)).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Rename" }))
    const rename = await screen.findByRole("dialog")
    const input = within(rename).getByRole("textbox")
    await user.clear(input)
    await user.type(input, "Work Mac")
    await user.click(within(rename).getByRole("button", { name: "Save" }))
    await waitFor(() =>
      expect(api.find("PATCH", "/api/auth/passkeys/pk1")[0]?.body).toEqual({
        name: "Work Mac",
      })
    )

    await user.click(await screen.findByRole("button", { name: "Delete" }))
    const confirm = await screen.findByRole("alertdialog")
    await user.click(within(confirm).getByRole("button", { name: "Delete" }))
    await waitFor(() =>
      expect(api.find("DELETE", "/api/auth/passkeys/pk1")).toHaveLength(1)
    )
    await waitFor(() =>
      expect(screen.queryByText("MacBook")).not.toBeInTheDocument()
    )
  })
})

describe("Settings → WebDAV, Integrations, About", () => {
  it("marks only the open section as current in the section list", async () => {
    routeFetch(base)
    renderApp("/settings/webdav")
    const nav = await screen.findByRole("navigation", { name: "Settings" })
    await waitFor(() =>
      expect(
        within(nav)
          .getAllByRole("link")
          .filter((link) => link.getAttribute("aria-current") === "page")
          .map((link) => link.textContent)
      ).toEqual(["WebDAV"])
    )
  })

  it("shows the address, the owner username and picks a client guide", async () => {
    const user = userEvent.setup()
    routeFetch(base)
    renderApp("/settings/webdav")
    expect(
      await screen.findByText(`${window.location.origin}/webdav/`)
    ).toBeInTheDocument()
    expect(screen.getByText("ada")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "rclone" }))
    expect(
      await screen.findByText(/rclone config create davflare webdav/)
    ).toBeInTheDocument()
  })

  it("warns when WebDAV is off or public read is on", async () => {
    routeFetch({
      ...base,
      "GET /api/config": {
        json: { ...CONFIG, webdav: false, publicRead: true },
      },
    })
    renderApp("/settings/webdav")
    expect(
      await screen.findByText(/WebDAV is switched off/)
    ).toBeInTheDocument()
    expect(screen.getByText(/Public read is on/)).toBeInTheDocument()
  })

  it("exports MCP configs per client and flags a disabled switch", async () => {
    const user = userEvent.setup()
    routeFetch({
      ...base,
      "GET /api/config": { json: { ...CONFIG, mcp: false } },
    })
    renderApp("/settings/integrations")
    const mcp = await screen.findByTestId("integration-mcp")
    await waitFor(() =>
      expect(within(mcp).getAllByText("Needs MCP").length).toBeGreaterThan(0)
    )
    expect(
      within(mcp).getByText(/mcp-remote/, { selector: "pre" })
    ).toBeInTheDocument()
    await user.click(within(mcp).getByRole("radio", { name: "Claude Code" }))
    expect(
      within(mcp).getByText(/claude mcp add-json davflare/)
    ).toBeInTheDocument()
    await user.click(within(mcp).getByRole("radio", { name: "Cursor" }))
    expect(
      within(mcp).getByText(/\$\{env:DAVFLARE_API_KEY\}/)
    ).toBeInTheDocument()
  })

  it("expands the other integrations", async () => {
    const user = userEvent.setup()
    routeFetch(base)
    renderApp("/settings/integrations")
    const images = await screen.findByTestId("integration-image-host")
    await user.click(
      within(images).getByRole("button", { name: /Image host clients/ })
    )
    await user.click(within(images).getByRole("radio", { name: "ShareX" }))
    expect(
      within(images).getByText(/"DestinationType": "ImageUploader"/)
    ).toBeInTheDocument()
    await user.click(
      within(screen.getByTestId("integration-backup")).getByRole("button", {
        name: /Scheduled backup/,
      })
    )
    expect(
      screen.getByText(/davflare sync push/, { selector: "pre" })
    ).toBeInTheDocument()
    await user.click(
      within(screen.getByTestId("integration-skill")).getByRole("button", {
        name: /Agent skill/,
      })
    )
    expect(
      screen.getByText(/name: davflare/, { selector: "pre" })
    ).toBeInTheDocument()
  })

  it("shows storage usage and the setup-check entry", async () => {
    routeFetch(base)
    renderApp("/settings/about")
    await screen.findByRole("progressbar", { name: "Storage" })
    expect(screen.getAllByText("3.2 GB").length).toBeGreaterThan(0)
    expect(
      screen.getByRole("progressbar", { name: "Storage" })
    ).toHaveAttribute("aria-valuenow", "32")
    expect(screen.getByRole("link", { name: /Setup check/ })).toHaveAttribute(
      "href",
      "/setup"
    )
  })
})
