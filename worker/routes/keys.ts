/**
 * Access tokens `/api/keys` (shared/api/tokens.ts, legacy/functions/api/keys.ts). Owner only;
 * tokens get 401 (legacy). Legacy request/response shapes and messages are kept; v2 adds optional
 * scopes/readOnly/root/kind.
 */
import {
  TOKEN_SCOPES,
  type CreateTokenResponse,
  type TokenKind,
  type TokenScope,
} from "@shared/api/tokens"
import { normalizeKey } from "@shared/paths"
import {
  createToken,
  deleteToken,
  generateRawKey,
  listTokens,
  requireOwner,
  toTokenSummary,
} from "../core/auth"
import { badRequest, json, noContent, pathError } from "../core/http"
import { isRecord, readJson } from "../core/validate"
import { createRouter } from "../hono"

export const keysRoutes = createRouter()

keysRoutes.get("/", async (c) => {
  requireOwner(c.get("principal"))
  const tokens = await listTokens(c.env.BUCKET)
  tokens.sort((a, b) =>
    String(b.record.createdAt || "").localeCompare(
      String(a.record.createdAt || "")
    )
  )
  return json(tokens.map((token) => toTokenSummary(token.record)))
})

function parseScopes(raw: unknown): TokenScope[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw) || raw.length === 0)
    throw badRequest("scopes 不合法", "bad_request")
  const scopes = [...new Set(raw)]
  if (
    !scopes.every((scope): scope is TokenScope =>
      TOKEN_SCOPES.includes(scope as TokenScope)
    )
  ) {
    throw badRequest("scopes 不合法", "bad_request")
  }
  return scopes
}

function parseKind(raw: unknown): TokenKind | undefined {
  if (raw === undefined || raw === null) return undefined
  if (raw === "api" || raw === "device") return raw
  throw badRequest("kind 不合法", "bad_request")
}

function parseRoot(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null
  if (typeof raw !== "string") throw badRequest("root 不合法", "bad_request")
  const result = normalizeKey(raw)
  if (!result.ok) throw pathError(result.problem)
  return result.key
}

keysRoutes.post("/", async (c) => {
  const principal = c.get("principal")
  requireOwner(principal)
  const body = await readJson(c.req.raw, 16 * 1024)
  if (!isRecord(body)) throw badRequest()

  const name = String(body.name ?? "")
    .trim()
    .slice(0, 64)
  if (!name) throw badRequest("请填写密钥名称")

  let rawKey = String(body.key ?? "").trim()
  if (rawKey) {
    if (/\s/.test(rawKey) || rawKey.length < 8 || rawKey.length > 256) {
      throw badRequest("自定义密钥需为 8–256 位且不含空白")
    }
  } else {
    rawKey = generateRawKey()
  }

  const expiresInHours = Number(body.expiresInHours)
  const expiresAt =
    Number.isFinite(expiresInHours) && expiresInHours > 0
      ? new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString()
      : null

  const kind = parseKind(body.kind)
  const scopes =
    parseScopes(body.scopes) ??
    (kind === "device" ? (["webdav"] as TokenScope[]) : undefined)
  const record = await createToken(c.env.BUCKET, {
    name,
    rawKey,
    expiresAt,
    createdBy: c.env.WEBDAV_USERNAME || "",
    scopes,
    readOnly: body.readOnly === true,
    root: parseRoot(body.root),
    kind,
  })
  const payload: CreateTokenResponse = {
    ...toTokenSummary(record),
    key: rawKey,
  }
  return json(payload)
})

keysRoutes.delete("/", async (c) => {
  requireOwner(c.get("principal"))
  const id = new URL(c.req.url).searchParams.get("id")
  if (!id) throw badRequest()
  await deleteToken(c.env.BUCKET, id)
  return noContent()
})
