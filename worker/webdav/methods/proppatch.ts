/**
 * PROPPATCH: dead properties in customMetadata, all-or-nothing (a protected property fails the
 * whole request: 403 for it, 424 for the rest). R2 cannot edit metadata in place, so the object is
 * rewritten — conditionally (a concurrent write wins and we retry) with the logical mtime pinned, so
 * clients such as Windows Explorer (Win32* properties after every upload) never see a phantom change.
 */
import { isDirectoryMarker } from "../../core/storage"
import {
  davError,
  escapeXml,
  resourceHref,
  xmlResponse,
  type DavContext,
} from "../context"
import {
  assertCanWrite,
  isProtectedProperty,
  preservedMetadata,
} from "../locks"
import {
  deadPropertyKey,
  parseProppatchRequest,
  renderEmptyPropertyElement,
  type DeadProperty,
} from "../xml"

const MAX_ATTEMPTS = 3

export async function handleProppatch(ctx: DavContext): Promise<Response> {
  const { request, key, storage } = ctx
  const state = await assertCanWrite(ctx, key)
  if (key === "" || state.object === null) throw davError(404, "Not Found")
  const operations = parseProppatchRequest(await request.text())
  if (operations === null) throw davError(400, "Bad Request")

  const failed = operations.filter((operation) =>
    isProtectedProperty(operation.property.localName)
  )
  if (failed.length === 0 && operations.length > 0) {
    const apply = (meta: Record<string, string>) => {
      const next = preservedMetadata(meta)
      for (const { action, property } of operations) {
        const name = deadPropertyKey(property.namespaceURI, property.localName)
        if (action === "set") next[name] = JSON.stringify(property)
        else delete next[name]
      }
      return next
    }
    let written: R2Object | null = null
    for (
      let attempt = 0;
      attempt < MAX_ATTEMPTS && written === null;
      attempt++
    ) {
      if (attempt > 0 && (await storage.head(key)) === null)
        throw davError(404, "Not Found")
      written = await storage.rewriteMetadata(key, apply)
    }
    if (written === null) throw davError(409, "Conflict")
  }

  const groups = new Map<string, string[]>()
  const add = (property: DeadProperty, status: string) => {
    const list = groups.get(status) ?? []
    list.push(renderEmptyPropertyElement({ ...property, valueXml: "" }))
    groups.set(status, list)
  }
  const successStatus =
    failed.length > 0 ? "HTTP/1.1 424 Failed Dependency" : "HTTP/1.1 200 OK"
  for (const operation of operations) {
    if (!failed.includes(operation)) add(operation.property, successStatus)
  }
  for (const operation of failed)
    add(operation.property, "HTTP/1.1 403 Forbidden")

  let xml = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:">
  <d:response>
    <d:href>${escapeXml(resourceHref(key, isDirectoryMarker(state.object)))}</d:href>`
  for (const [status, names] of groups) {
    xml += `
    <d:propstat>
      <d:prop>
${names.map((name) => `        ${name}`).join("\n")}
      </d:prop>
      <d:status>${status}</d:status>
    </d:propstat>`
  }
  xml += `
  </d:response>
</d:multistatus>`
  return xmlResponse(xml, 207)
}
