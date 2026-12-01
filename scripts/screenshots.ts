/**
 * Visual check: drives the dev server with Playwright and writes screenshots.
 *
 *   node scripts/screenshots.ts [--seed] [--out <dir>] [--base http://localhost:5180] [--only <name,…>]
 *
 * Starts `vite dev` on the base URL's port when nothing is listening. Credentials come from
 * `.dev.vars` (WEBDAV_USERNAME / WEBDAV_PASSWORD). `--seed` uploads a small demo library first.
 * Every page is captured at desktop 1440×900 and phone 390×844, in light and dark.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process"
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright"

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(`--${name}`)
const option = (name: string, fallback: string) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback
}

const BASE = option("base", "http://localhost:5180")
const OUT = resolve(
  option("out", join(process.cwd(), "test-results", "screens"))
)
const ONLY = option("only", "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean)

function devVars(): Record<string, string> {
  try {
    return Object.fromEntries(
      readFileSync(".dev.vars", "utf8")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#") && line.includes("="))
        .map((line) => [
          line.slice(0, line.indexOf("=")),
          line.slice(line.indexOf("=") + 1),
        ])
    )
  } catch {
    return {}
  }
}

const vars = devVars()
const USERNAME = vars.WEBDAV_USERNAME ?? "admin"
const PASSWORD = vars.WEBDAV_PASSWORD ?? "password"
/** R2 bucket name from wrangler.jsonc (local state is keyed by it; R2 buckets cannot be renamed). */
const BUCKET = "davflare-photo"

/** The dev server reloads the Worker when its code changes; retry transient socket errors. */
async function request(
  url: string,
  init?: RequestInit,
  attempts = 4
): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, init)
    } catch (error) {
      if (attempt >= attempts) throw error
      await new Promise((done) => setTimeout(done, 1000 * attempt))
    }
  }
}

async function reachable(url: string) {
  try {
    return (await fetch(url)).ok
  } catch {
    return false
  }
}

async function ensureServer(): Promise<ChildProcess | null> {
  if (await reachable(`${BASE}/api/health`)) return null
  const port = new URL(BASE).port || "5180"
  const child = spawn("npx", ["vite", "dev", "--port", port, "--strictPort"], {
    stdio: "ignore",
  })
  for (let i = 0; i < 120; i++) {
    if (await reachable(`${BASE}/api/health`)) return child
    await new Promise((done) => setTimeout(done, 500))
  }
  child.kill()
  throw new Error(`dev server did not start on ${BASE}`)
}

/* ---------------------------------------------------------------------------------------------- */
/* Demo library                                                                                    */

async function login(): Promise<string> {
  const response = await request(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Origin: BASE,
    },
    body: JSON.stringify({ username: USERNAME, password: PASSWORD }),
  })
  if (!response.ok)
    throw new Error(`login failed: ${response.status} ${await response.text()}`)
  const cookie = response.headers.get("set-cookie") ?? ""
  return cookie.split(";")[0]
}

const DEMO_FOLDERS = [
  "Photos",
  "Photos/2024 Kyoto",
  "Documents",
  "Projects",
  "Music",
  "Videos",
  "Backups",
]

const DEMO_FILES: Array<{ path: string; size: number; type: string }> = [
  { path: "Annual report 2025.pdf", size: 2_481_000, type: "application/pdf" },
  {
    path: "Budget.xlsx",
    size: 184_320,
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
  {
    path: "Pitch deck.pptx",
    size: 8_730_000,
    type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  },
  { path: "Notes.md", size: 6_210, type: "text/markdown" },
  { path: "Sunset over the bay.jpg", size: 4_120_000, type: "image/jpeg" },
  { path: "Weekend trip.mov", size: 48_200_000, type: "video/quicktime" },
  { path: "Field recording.m4a", size: 3_400_000, type: "audio/mp4" },
  { path: "Website source.zip", size: 12_900_000, type: "application/zip" },
  { path: "deploy.ts", size: 3_100, type: "text/plain" },
  { path: "Photos/Harbour at dawn.jpg", size: 5_210_000, type: "image/jpeg" },
  { path: "Photos/Portrait.heic", size: 2_900_000, type: "image/heic" },
  {
    path: "Documents/Lease agreement.pdf",
    size: 1_204_000,
    type: "application/pdf",
  },
  {
    path: "Documents/Resume.docx",
    size: 96_000,
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
]

/** Writes straight into the local R2 state shared with `vite dev` (used until /api/upload exists). */
function putLocal(key: string, size: number, type: string) {
  const dir = mkdtempSync(join(tmpdir(), "davflare-seed-"))
  const file = join(dir, "blob")
  writeFileSync(file, new Uint8Array(size))
  const result = spawnSync(
    "npx",
    [
      "wrangler",
      "r2",
      "object",
      "put",
      `${BUCKET}/${key}`,
      "--file",
      file,
      "--content-type",
      type,
      "--local",
    ],
    { stdio: "pipe", encoding: "utf8" }
  )
  rmSync(dir, { recursive: true, force: true })
  if (result.status !== 0) throw new Error(result.stderr || result.stdout)
}

async function seed() {
  const cookie = await login()
  const headers = { Cookie: cookie, Origin: BASE, Accept: "application/json" }
  for (const path of DEMO_FOLDERS) {
    const response = await request(`${BASE}/api/mkdir`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ path }),
    })
    // Until /api/mkdir lands: a zero-byte directory marker (worker/core/storage.ts conventions).
    if (response.status === 501) putLocal(path, 0, "application/x-directory")
  }
  let viaApi = true
  for (const file of DEMO_FILES) {
    const slash = file.path.lastIndexOf("/")
    const folder = slash < 0 ? "" : file.path.slice(0, slash + 1)
    const name = slash < 0 ? file.path : file.path.slice(slash + 1)
    if (viaApi) {
      try {
        const response = await fetch(
          `${BASE}/api/upload?path=${encodeURIComponent(folder)}&overwrite=1`,
          {
            method: "POST",
            headers: {
              ...headers,
              "X-File-Name": encodeURIComponent(name),
              "Content-Type": file.type,
            },
            body: new Uint8Array(file.size),
          }
        )
        if (response.ok) continue
        if (response.status !== 501) {
          console.warn(
            `seed ${file.path}: ${response.status} ${await response.text()}`
          )
          continue
        }
      } catch {
        // The endpoint may answer before reading the body; fall back below.
      }
      viaApi = false
    }
    try {
      putLocal(file.path, file.size, file.type)
    } catch (error) {
      console.warn(`seed ${file.path}: ${(error as Error).message}`)
    }
  }
  console.log(
    `seeded ${DEMO_FOLDERS.length} folders, ${DEMO_FILES.length} files${viaApi ? "" : " (local R2)"}`
  )
}

/* ---------------------------------------------------------------------------------------------- */
/* Shots                                                                                           */

interface Shot {
  name: string
  path: string
  auth: boolean
  /** Runs after navigation (open the palette, switch views…). */
  prepare?: (page: Page) => Promise<void>
}

const SHOTS: Shot[] = [
  { name: "login", path: "/login", auth: false },
  { name: "files", path: "/files", auth: true },
  {
    name: "files-list",
    path: "/files?view=list",
    auth: true,
  },
  { name: "folder", path: "/files/Photos", auth: true },
  { name: "empty-folder", path: "/files/Videos", auth: true },
  { name: "settings", path: "/settings", auth: true },
  { name: "shares", path: "/shares", auth: true },
  {
    name: "palette",
    path: "/files",
    auth: true,
    prepare: async (page) => {
      await page.keyboard.press(
        process.platform === "darwin" ? "Meta+K" : "Control+K"
      )
      await page.waitForTimeout(250)
    },
  },
  { name: "not-found", path: "/files/does-not-exist", auth: true },
]

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900, isMobile: false },
  { name: "phone", width: 390, height: 844, isMobile: true },
] as const

async function signIn(context: BrowserContext) {
  const response = await context.request.post(`${BASE}/api/auth/login`, {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Origin: BASE,
    },
    data: { username: USERNAME, password: PASSWORD },
  })
  if (!response.ok()) throw new Error(`login failed: ${response.status()}`)
}

async function capture(browser: Browser) {
  mkdirSync(OUT, { recursive: true })
  const problems: string[] = []
  const shots = ONLY.length
    ? SHOTS.filter((shot) => ONLY.includes(shot.name))
    : SHOTS

  for (const scheme of ["light", "dark"] as const) {
    for (const viewport of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 2,
        isMobile: viewport.isMobile,
        hasTouch: viewport.isMobile,
        colorScheme: scheme,
        locale: "zh-CN",
      })
      let signedIn = false
      for (const shot of shots) {
        if (shot.auth && !signedIn) {
          await signIn(context)
          signedIn = true
        }
        const page = await context.newPage()
        const where = `${shot.name}/${viewport.name}/${scheme}`
        page.on("console", (message) => {
          if (message.type() === "error" || message.type() === "warning")
            problems.push(`[${where}] ${message.text().split("\n")[0]}`)
        })
        page.on("pageerror", (error) =>
          problems.push(`[${where}] ${error.message.split("\n")[0]}`)
        )
        await page.goto(`${BASE}${shot.path}`, { waitUntil: "networkidle" })
        await page.waitForTimeout(400)
        await shot.prepare?.(page)
        const file = join(OUT, `${shot.name}-${viewport.name}-${scheme}.png`)
        await page.screenshot({ path: file })
        console.log(file)
        await page.close()
      }
      await context.close()
    }
  }
  if (problems.length) {
    console.log("\nConsole problems:")
    const byMessage = new Map<string, string[]>()
    for (const line of problems) {
      const message = line.slice(line.indexOf("] ") + 2)
      byMessage.set(message, [
        ...(byMessage.get(message) ?? []),
        line.slice(1, line.indexOf("]")),
      ])
    }
    for (const [message, places] of byMessage)
      console.log(
        `  ${message}\n    ↳ ${[...new Set(places)].slice(0, 6).join(", ")}`
      )
  }
}

const server = await ensureServer()
try {
  if (flag("seed")) await seed()
  const browser = await chromium.launch({ channel: "chromium" })
  try {
    await capture(browser)
  } finally {
    await browser.close()
  }
} finally {
  server?.kill()
}
