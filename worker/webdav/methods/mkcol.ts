/**
 * MKCOL: create a directory marker. Existing resources — including prefix-only directories — are 405,
 * a missing parent is 409, a request body is 415.
 */
import { createdResponse, davError, type DavContext } from "../context"
import { assertCanWrite } from "../locks"
import { assertParentCollection } from "./shared"

async function hasBody(request: Request): Promise<boolean> {
  const length = request.headers.get("Content-Length")
  if (length !== null) return Number(length) > 0
  if (request.body === null) return false
  const reader = request.body.getReader()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (value && value.byteLength > 0) return true
      if (done) return false
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

export async function handleMkcol(ctx: DavContext): Promise<Response> {
  const { request, key, storage } = ctx
  if (key === "") throw davError(405, "Method Not Allowed")
  if (await hasBody(request)) throw davError(415, "Unsupported Media Type")
  await assertCanWrite(ctx, key)
  if (await storage.stat(key)) throw davError(405, "Method Not Allowed")
  await assertParentCollection(storage, key)
  await storage.putDirectoryMarker(key)
  return createdResponse(key, true)
}
