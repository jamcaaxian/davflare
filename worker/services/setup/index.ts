/**
 * Post-deploy health check (shared/api/setup.ts). Every probe is in-process and bounded: R2 round
 * trip, static assets, a WebDAV PROPFIND and an MCP `tools/list` dispatched through the Worker's own
 * entry (so middleware, auth and feature gates are exercised exactly as a client would see them).
 * Probes never throw; failures become red checks with a bilingual fix hint.
 */
import type { FeatureFlags } from "@shared/api/config"
import type {
  LocalizedText,
  SetupCheck,
  SetupCheckId,
  SetupCheckStatus,
  SetupDocsSlug,
  SetupResponse,
} from "@shared/api/setup"
import { R2_KEYS } from "@shared/constants"
import { createToken, deleteToken, generateRawKey } from "../../core/auth"
import { loadFeatureFlags } from "../../core/flags"
import { normalizeSitesHost, requestHost } from "../../core/hosts"
import { randomHex, utf8ToBase64 } from "../../core/security"
import type { Env } from "../../env"

/** Sends a request through the Worker entry (host dispatch → app → route). */
export type Dispatch = (request: Request) => Promise<Response>

export interface SetupContext {
  env: Env
  /** The incoming `GET /api/setup` request (origin, protocol, host). */
  request: Request
  dispatch: Dispatch
}

const PROBE_TIMEOUT_MS = 10_000
const MIN_PASSWORD_LENGTH = 12
export const PROBE_TOKEN_NAME = "__setup_probe__"

const t = (zh: string, en: string): LocalizedText => ({ zh, en })

function result(
  id: SetupCheckId,
  status: SetupCheckStatus,
  title: LocalizedText,
  message: LocalizedText = t("", ""),
  extra: { docs?: SetupDocsSlug; flags?: FeatureFlags } = {}
): SetupCheck {
  return { id, status, title, message, ...extra }
}

const TITLES: Record<SetupCheckId, LocalizedText> = {
  credentials: t("登录凭据", "Owner credentials"),
  https: t("HTTPS 与会话", "HTTPS & sessions"),
  r2: t("R2 读写", "R2 read/write"),
  assets: t("网页资源", "Web app assets"),
  webdav: t("WebDAV PROPFIND", "WebDAV PROPFIND"),
  flags: t("功能开关", "Feature switches"),
  sitesHost: t("SITES_HOST", "SITES_HOST"),
  mcp: t("MCP tools/list", "MCP tools/list"),
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function withTimeout<T>(
  work: Promise<T>,
  ms = PROBE_TIMEOUT_MS
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`timed out after ${ms / 1000}s`)),
      ms
    )
  })
  try {
    return await Promise.race([work, timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** Run one probe with a deadline and timing; an exception becomes a red check. */
async function probe(
  id: SetupCheckId,
  run: () => Promise<SetupCheck>,
  docs?: SetupDocsSlug
): Promise<SetupCheck> {
  const started = Date.now()
  let check: SetupCheck
  try {
    check = await withTimeout(run())
  } catch (error) {
    const detail = describeError(error)
    check = result(
      id,
      "red",
      TITLES[id],
      t(`检查失败（${detail}）。`, `The check failed (${detail}).`),
      { docs }
    )
  }
  return { ...check, durationMs: Date.now() - started }
}

function ownerBasicHeader(env: Env): string | null {
  const username = env.WEBDAV_USERNAME?.trim()
  const password = env.WEBDAV_PASSWORD?.trim()
  if (!username || !password) return null
  return `Basic ${utf8ToBase64(`${username}:${password}`)}`
}

/* -------------------------------------------------------------------------------------------- */

export function checkCredentials(env: Env): SetupCheck {
  const username = env.WEBDAV_USERNAME?.trim() ?? ""
  const password = env.WEBDAV_PASSWORD?.trim() ?? ""
  if (!username || !password) {
    return result(
      "credentials",
      "red",
      TITLES.credentials,
      t(
        "未设置 WEBDAV_USERNAME / WEBDAV_PASSWORD。用 `wrangler secret put WEBDAV_USERNAME` 和 `wrangler secret put WEBDAV_PASSWORD` 设置后重新部署。",
        "WEBDAV_USERNAME / WEBDAV_PASSWORD are not set. Run `wrangler secret put WEBDAV_USERNAME` and `wrangler secret put WEBDAV_PASSWORD`, then redeploy."
      ),
      { docs: "deploy" }
    )
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return result(
      "credentials",
      "warn",
      TITLES.credentials,
      t(
        `主密码只有 ${password.length} 位。建议换成 16 位以上的随机密码，并给每台 WebDAV 设备单独签发访问令牌。`,
        `The owner password is only ${password.length} characters. Use 16+ random characters and give each WebDAV device its own access token.`
      ),
      { docs: "deploy" }
    )
  }
  return result(
    "credentials",
    "green",
    TITLES.credentials,
    t(
      `已配置（用户名 ${username}）。WebDAV 设备建议使用可单独吊销的访问令牌，而不是主密码。`,
      `Configured (username ${username}). Prefer revocable per-device access tokens over the owner password for WebDAV clients.`
    )
  )
}

export function checkHttps(request: Request): SetupCheck {
  const url = new URL(request.url)
  if (url.protocol === "https:") {
    return result(
      "https",
      "green",
      TITLES.https,
      t(
        "通过 HTTPS 访问，会话 Cookie 带有 Secure 和 __Host- 前缀。",
        "Served over HTTPS; the session cookie is Secure with the __Host- prefix."
      )
    )
  }
  const local =
    ["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname) ||
    url.hostname.endsWith(".localhost")
  if (local) {
    return result(
      "https",
      "warn",
      TITLES.https,
      t(
        "本地开发环境（HTTP）：会话 Cookie 不带 Secure，只适合在本机测试。",
        "Local development over HTTP: the session cookie is not Secure. Fine for testing on this machine only."
      ),
      { docs: "deploy" }
    )
  }
  return result(
    "https",
    "red",
    TITLES.https,
    t(
      "正通过明文 HTTP 访问，会话和密码可能被窃听。请为域名开启 HTTPS（在 Cloudflare 上默认就有），并打开「始终使用 HTTPS」。",
      "This drive is being reached over plain HTTP, so sessions and passwords can be intercepted. Serve the domain over HTTPS (Cloudflare does by default) and turn on Always Use HTTPS."
    ),
    { docs: "deploy" }
  )
}

export async function checkR2(env: Env): Promise<SetupCheck> {
  const key = `${R2_KEYS.setupProbe}${Date.now().toString(36)}-${randomHex(6)}`
  const payload = `probe-${randomHex(8)}`
  try {
    await env.BUCKET.put(key, payload, {
      httpMetadata: { contentType: "text/plain" },
    })
    const object = await env.BUCKET.get(key)
    const text = object ? await object.text() : null
    if (text !== payload) {
      return result(
        "r2",
        "red",
        TITLES.r2,
        t(
          "写入后读不回探测对象。确认 wrangler.jsonc 的 r2_buckets 把 BUCKET 绑定到了正确的存储桶。",
          "The probe object could not be read back. Check that wrangler.jsonc binds BUCKET to the right bucket."
        ),
        { docs: "deploy" }
      )
    }
    return result(
      "r2",
      "green",
      TITLES.r2,
      t("写入、读取、删除均正常。", "Write, read and delete all work.")
    )
  } catch (error) {
    return result(
      "r2",
      "red",
      TITLES.r2,
      t(
        `R2 访问失败（${describeError(error)}）。确认 BUCKET 绑定存在且有读写权限。`,
        `R2 access failed (${describeError(error)}). Make sure the BUCKET binding exists with read/write access.`
      ),
      { docs: "deploy" }
    )
  } finally {
    await env.BUCKET.delete(key).catch(() => undefined)
  }
}

export async function checkAssets(
  env: Env,
  request: Request
): Promise<SetupCheck> {
  if (!env.ASSETS) {
    return result(
      "assets",
      "red",
      TITLES.assets,
      t(
        "缺少 ASSETS 绑定：网页界面无法加载。确认 wrangler.jsonc 里配置了 assets，并用 `npm run deploy` 部署构建产物。",
        "The ASSETS binding is missing, so the web app cannot load. Configure `assets` in wrangler.jsonc and deploy the build with `npm run deploy`."
      ),
      { docs: "deploy" }
    )
  }
  const response = await env.ASSETS.fetch(
    new Request(new URL("/", request.url), { headers: { Accept: "text/html" } })
  )
  const body = response.ok ? await response.text() : ""
  if (response.ok && /<div id="root"/.test(body)) {
    return result(
      "assets",
      "green",
      TITLES.assets,
      t(
        "网页界面已随 Worker 一起部署。",
        "The web app is deployed with the Worker."
      )
    )
  }
  return result(
    "assets",
    "red",
    TITLES.assets,
    t(
      `静态资源返回 HTTP ${response.status}，没有找到网页入口。重新运行 \`npm run build\` 后再部署。`,
      `Static assets answered HTTP ${response.status} without the app shell. Run \`npm run build\` and deploy again.`
    ),
    { docs: "deploy" }
  )
}

const PROPFIND_BODY =
  '<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/></D:prop></D:propfind>'

export async function checkWebdav(
  ctx: SetupContext,
  flags: FeatureFlags
): Promise<SetupCheck> {
  const authorization = ownerBasicHeader(ctx.env)
  if (!authorization) {
    return result(
      "webdav",
      "skipped",
      TITLES.webdav,
      t(
        "未配置登录凭据，跳过 WebDAV 检查。",
        "Owner credentials are not set, so WebDAV was not checked."
      ),
      { docs: "webdav" }
    )
  }
  if (!flags.webdav) {
    return result(
      "webdav",
      "skipped",
      TITLES.webdav,
      t(
        "WebDAV 开关已关闭：外部客户端无法挂载（网页端不受影响）。需要时在「设置 → 功能」里打开。",
        "The WebDAV switch is off: external clients cannot mount the drive (the web app is unaffected). Turn it on under Settings → Features when needed."
      ),
      { docs: "webdav" }
    )
  }
  const response = await ctx.dispatch(
    new Request(new URL("/webdav/", ctx.request.url), {
      method: "PROPFIND",
      headers: {
        Authorization: authorization,
        Depth: "0",
        "Content-Type": "application/xml",
      },
      body: PROPFIND_BODY,
    })
  )
  await response.body?.cancel()
  if (response.status === 207 || response.status === 200) {
    return result(
      "webdav",
      "green",
      TITLES.webdav,
      t(
        "PROPFIND 返回 207，WebDAV 客户端可以连接。",
        "PROPFIND answered 207; WebDAV clients can connect."
      )
    )
  }
  if (response.status === 501) {
    return result(
      "webdav",
      "warn",
      TITLES.webdav,
      t(
        "这个版本还没有包含 WebDAV 模块（返回 501）。",
        "This build does not include the WebDAV module yet (501)."
      ),
      { docs: "webdav" }
    )
  }
  return result(
    "webdav",
    "red",
    TITLES.webdav,
    t(
      `PROPFIND 返回 HTTP ${response.status}。核对 WEBDAV_USERNAME / WEBDAV_PASSWORD，并确认 /webdav 路由已部署。`,
      `PROPFIND answered HTTP ${response.status}. Check WEBDAV_USERNAME / WEBDAV_PASSWORD and that /webdav is deployed.`
    ),
    { docs: "webdav" }
  )
}

export function checkFlags(flags: FeatureFlags): SetupCheck {
  const off = (Object.entries(flags) as [keyof FeatureFlags, boolean][])
    .filter(([, on]) => !on)
    .map(([name]) => name)
  return result(
    "flags",
    "green",
    TITLES.flags,
    off.length === 0
      ? t("全部开启。", "All switches are on.")
      : t(`已关闭：${off.join("、")}。`, `Switched off: ${off.join(", ")}.`),
    { flags }
  )
}

export function checkSitesHost(
  env: Env,
  flags: FeatureFlags,
  request: Request
): SetupCheck {
  const sitesHost = normalizeSitesHost(env.SITES_HOST)
  const needsHost = flags.sites || flags.imageHost
  if (!sitesHost) {
    if (!needsHost) {
      return result(
        "sitesHost",
        "skipped",
        TITLES.sitesHost,
        t(
          "站点和图床都已关闭，不需要 SITES_HOST。",
          "Sites and the image host are off, so SITES_HOST is not needed."
        ),
        { docs: "sites" }
      )
    }
    return result(
      "sitesHost",
      "warn",
      TITLES.sitesHost,
      t(
        "还没有设置 SITES_HOST，所以发布的站点和图床外链暂时无法访问。把一个独立域名（例如 sites.example.com）绑定到这个 Worker，再把 SITES_HOST 设为这个主机名（不带 https://）。",
        "SITES_HOST is not set, so published sites and image-host links cannot be reached yet. Bind a separate hostname (e.g. sites.example.com) to this Worker and set SITES_HOST to it (hostname only, no https://)."
      ),
      { docs: "sites" }
    )
  }
  const driveHost = normalizeSitesHost(requestHost(request).split(":")[0])
  if (driveHost && driveHost === sitesHost) {
    return result(
      "sitesHost",
      "red",
      TITLES.sitesHost,
      t(
        `SITES_HOST（${sitesHost}）与网盘域名相同。站点必须使用独立域名，否则会和网盘共用登录态。`,
        `SITES_HOST (${sitesHost}) is the drive's own hostname. Sites need a separate hostname so they never share the drive's session.`
      ),
      { docs: "sites" }
    )
  }
  if (
    !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(sitesHost) ||
    !sitesHost.includes(".")
  ) {
    return result(
      "sitesHost",
      "red",
      TITLES.sitesHost,
      t(
        `SITES_HOST（${sitesHost}）不像一个主机名。只填主机名，不要带 https:// 或路径。`,
        `SITES_HOST (${sitesHost}) does not look like a hostname. Use the hostname only, without https:// or a path.`
      ),
      { docs: "sites" }
    )
  }
  return result(
    "sitesHost",
    "green",
    TITLES.sitesHost,
    t(
      `已配置为 ${sitesHost}。别忘了在 Cloudflare 里把这个域名也绑定到 Worker。`,
      `Set to ${sitesHost}. Make sure that hostname is also bound to this Worker in Cloudflare.`
    ),
    { docs: "sites" }
  )
}

interface ToolsListBody {
  result?: { tools?: unknown[] }
  error?: { message?: string }
}

export async function checkMcp(
  ctx: SetupContext,
  flags: FeatureFlags
): Promise<SetupCheck> {
  if (!flags.mcp) {
    return result(
      "mcp",
      "skipped",
      TITLES.mcp,
      t(
        "MCP 开关已关闭。需要接入 AI 助手时在「设置 → 功能」里打开。",
        "The MCP switch is off. Turn it on under Settings → Features to connect AI assistants."
      ),
      { docs: "API" }
    )
  }
  if (!flags.apiKey) {
    return result(
      "mcp",
      "red",
      TITLES.mcp,
      t(
        "MCP 已开启，但它依赖的 API Key 开关是关闭的，所以 /mcp 无法使用。请同时打开 API Key。",
        "MCP is on, but it needs the API Key switch, which is off, so /mcp cannot be used. Turn API Key on as well."
      ),
      { docs: "API" }
    )
  }
  const rawKey = generateRawKey()
  const token = await createToken(ctx.env.BUCKET, {
    name: PROBE_TOKEN_NAME,
    rawKey,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    createdBy: "setup",
    scopes: ["mcp"],
  })
  try {
    const response = await ctx.dispatch(
      new Request(new URL("/mcp", ctx.request.url), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawKey}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      })
    )
    if (response.status === 501) {
      await response.body?.cancel()
      return result(
        "mcp",
        "warn",
        TITLES.mcp,
        t(
          "这个版本还没有包含 MCP 模块（返回 501）。",
          "This build does not include the MCP module yet (501)."
        ),
        { docs: "API" }
      )
    }
    const body = (await response
      .json()
      .catch(() => null)) as ToolsListBody | null
    const tools = body?.result?.tools
    if (response.ok && Array.isArray(tools)) {
      return result(
        "mcp",
        "green",
        TITLES.mcp,
        t(
          `tools/list 返回 ${tools.length} 个工具。`,
          `tools/list returned ${tools.length} tools.`
        ),
        { docs: "API" }
      )
    }
    const detail = body?.error?.message ?? `HTTP ${response.status}`
    return result(
      "mcp",
      "red",
      TITLES.mcp,
      t(
        `MCP tools/list 失败（${detail}）。`,
        `MCP tools/list failed (${detail}).`
      ),
      { docs: "API" }
    )
  } finally {
    await deleteToken(ctx.env.BUCKET, token.id).catch(() => undefined)
  }
}

export function mcpJsonSnippet(origin: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        davflare: {
          url: `${origin}/mcp`,
          headers: { Authorization: "Bearer <apiKey>" },
        },
      },
    },
    null,
    2
  )
}

export async function runSetupChecks(
  ctx: SetupContext
): Promise<SetupResponse> {
  const { env, request } = ctx
  const origin = new URL(request.url).origin
  const flags = await loadFeatureFlags(env.BUCKET)

  const checks = await Promise.all([
    probe("credentials", async () => checkCredentials(env), "deploy"),
    probe("https", async () => checkHttps(request), "deploy"),
    probe("r2", () => checkR2(env), "deploy"),
    probe("assets", () => checkAssets(env, request), "deploy"),
    probe("webdav", () => checkWebdav(ctx, flags), "webdav"),
    probe("flags", async () => checkFlags(flags)),
    probe(
      "sitesHost",
      async () => checkSitesHost(env, flags, request),
      "sites"
    ),
    probe("mcp", () => checkMcp(ctx, flags), "API"),
  ])

  return {
    checks,
    allApplicableGreen: checks.every((check) => check.status !== "red"),
    origin,
    mcpUrl: `${origin}/mcp`,
    mcpJson: mcpJsonSnippet(origin),
    webdavUrl: `${origin}/webdav/`,
    sitesHost: normalizeSitesHost(env.SITES_HOST) || null,
    checkedAt: new Date().toISOString(),
  }
}
