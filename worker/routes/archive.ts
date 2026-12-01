/**
 * `/api/archive` (legacy contract: docs/API.md, legacy/functions/api/archive.ts):
 *
 *   GET  ?path=<folder or file>                  → <name>.zip (folders: entries relative to the folder)
 *   POST {keys, base?}                           → multi-selection; with `base` entries are relative
 *                                                  to it and the zip is `<base>.zip`, else archive.zip
 *   POST application/x-www-form-urlencoded       → same, fields `keys` (JSON array) and `base` — lets
 *                                                  the web app submit a native form so the browser
 *                                                  streams the download straight to disk.
 *
 * v2: ZIP64, an exact Content-Length (progress bars), 8000 entries per archive.
 * Auth: owner or a token with scope "api"; every key must be inside a rooted token's root.
 */
import { normalizeKey } from "@shared/paths"
import { assertWithinRoot, requireScope } from "../core/auth"
import { contentDisposition } from "../core/disposition"
import { badRequest, expectKey } from "../core/http"
import { isRecord, readJson } from "../core/validate"
import { createRouter } from "../hono"
import {
  archiveKey,
  archiveSelection,
  type ArchiveStream,
} from "../services/archive"

export const archiveRoutes = createRouter()

function zipResponse(archive: ArchiveStream): Response {
  // FixedLengthStream makes the runtime send Content-Length instead of chunked encoding.
  const { readable, writable } = new FixedLengthStream(archive.size)
  archive.stream.pipeTo(writable).catch(() => undefined)
  return new Response(readable, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(archive.size),
      "Content-Disposition": contentDisposition(
        archive.filename,
        "attachment",
        "archive.zip"
      ),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

interface SelectionInput {
  keys: string[]
  base: string | null
}

function parseSelection(keys: unknown, base: unknown): SelectionInput {
  if (
    !Array.isArray(keys) ||
    keys.length === 0 ||
    keys.some((key) => typeof key !== "string")
  )
    throw badRequest()
  if (base !== undefined && base !== null && typeof base !== "string")
    throw badRequest()
  return {
    keys: keys as string[],
    base: typeof base === "string" ? base : null,
  }
}

async function readSelection(request: Request): Promise<SelectionInput> {
  const contentType = (request.headers.get("Content-Type") ?? "").toLowerCase()
  if (
    contentType.includes("application/x-www-form-urlencoded") ||
    contentType.includes("multipart/form-data")
  ) {
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      throw badRequest()
    }
    let keys: unknown
    try {
      keys = JSON.parse(String(form.get("keys") ?? ""))
    } catch {
      throw badRequest()
    }
    const base = form.get("base")
    return parseSelection(
      keys,
      base === null || base === "" ? null : String(base)
    )
  }
  const body = await readJson(request)
  if (!isRecord(body)) throw badRequest()
  return parseSelection(body.keys, body.base)
}

archiveRoutes.get("/", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const key = expectKey(
    normalizeKey(new URL(c.req.url).searchParams.get("path"))
  )
  assertWithinRoot(principal, key)
  return zipResponse(await archiveKey(c.env, key))
})

archiveRoutes.post("/", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const selection = await readSelection(c.req.raw)
  for (const raw of selection.keys)
    assertWithinRoot(principal, expectKey(normalizeKey(raw)))
  if (selection.base)
    assertWithinRoot(principal, expectKey(normalizeKey(selection.base)))
  return zipResponse(await archiveSelection(c.env, selection))
})
