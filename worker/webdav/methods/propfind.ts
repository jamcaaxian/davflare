/**
 * PROPFIND. Depth 0 answers in one piece; Depth 1 streams one R2 page at a time (memory stays flat
 * for huge folders); Depth infinity (also the RFC default when the header is missing) is bounded by
 * PROPFIND_INFINITY_LIMIT and otherwise refused with `propfind-finite-depth` (RFC 4918 §9.1).
 * Prefix-only directories are synthesised as collections. Root-limited tokens only see their tree.
 */
import { canSee, type Principal } from "../../core/auth"
import { HttpError } from "../../core/http"
import { isDirectoryMarker, type Entry, type Storage } from "../../core/storage"
import {
  davError,
  PROPFIND_INFINITY_LIMIT,
  xmlResponse,
  type DavContext,
} from "../context"
import {
  MULTISTATUS_CLOSE,
  MULTISTATUS_OPEN,
  parsePropfindRequest,
  renderPropfindResponse,
  resourceFromObject,
  virtualCollection,
  type DavResource,
  type PropfindRequest,
} from "../xml"
import { loadResource } from "./shared"

const FINITE_DEPTH_BODY = `<?xml version="1.0" encoding="utf-8"?>
<d:error xmlns:d="DAV:"><d:propfind-finite-depth/></d:error>`

function entryResource(entry: Entry): DavResource {
  if (entry.kind === "file") return resourceFromObject(entry.object, false)
  return entry.marker
    ? resourceFromObject(entry.marker, true)
    : virtualCollection(entry.key)
}

/** Direct children, one rendered chunk per R2 page. */
async function* depthOnePages(
  storage: Storage,
  prefix: string,
  request: PropfindRequest,
  principal: Principal
): AsyncGenerator<string> {
  const seen = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await storage.listChildren(prefix, { cursor, limit: 1000 })
    let chunk = ""
    for (const entry of page.entries) {
      if (seen.has(entry.key) || !canSee(principal, entry.key)) continue
      seen.add(entry.key)
      chunk += renderPropfindResponse(entryResource(entry), request)
    }
    if (chunk) yield chunk
    cursor = page.cursor
  } while (cursor)
}

/** Every descendant (with implied directories), or null when the tree exceeds the limit. */
async function infinityResources(
  storage: Storage,
  prefix: string,
  principal: Principal
): Promise<DavResource[] | null> {
  const byKey = new Map<string, DavResource>()
  try {
    for await (const object of storage.walk(prefix, {
      limit: PROPFIND_INFINITY_LIMIT,
    })) {
      const parts = object.key.slice(prefix.length).split("/")
      for (let index = 1; index < parts.length; index++) {
        const dirKey = prefix + parts.slice(0, index).join("/")
        const existing = byKey.get(dirKey)
        if (!existing) byKey.set(dirKey, virtualCollection(dirKey))
        else if (!existing.isCollection) existing.isCollection = true
      }
      const current = byKey.get(object.key)
      byKey.set(
        object.key,
        resourceFromObject(
          object,
          isDirectoryMarker(object) || current?.isCollection === true
        )
      )
    }
  } catch (error) {
    if (error instanceof HttpError && error.code === "too_many_objects")
      return null
    throw error
  }
  return [...byKey.values()].filter((resource) =>
    canSee(principal, resource.key)
  )
}

function streamMultistatus(
  first: string,
  rest: AsyncIterator<string>
): Response {
  const encoder = new TextEncoder()
  let opened = false
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!opened) {
        opened = true
        controller.enqueue(encoder.encode(MULTISTATUS_OPEN + first))
        return
      }
      const { value, done } = await rest.next()
      if (done) {
        controller.enqueue(encoder.encode(MULTISTATUS_CLOSE))
        controller.close()
      } else {
        controller.enqueue(encoder.encode(value))
      }
    },
    async cancel() {
      await rest.return?.(undefined)
    },
  })
  return new Response(body, {
    status: 207,
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  })
}

async function* chunked(
  resources: DavResource[],
  request: PropfindRequest,
  size = 200
): AsyncGenerator<string> {
  for (let index = 0; index < resources.length; index += size) {
    yield resources
      .slice(index, index + size)
      .map((resource) => renderPropfindResponse(resource, request))
      .join("")
  }
}

export async function handlePropfind(ctx: DavContext): Promise<Response> {
  const { request, key, storage, principal } = ctx
  const parsed = parsePropfindRequest(await request.text())
  if (!parsed) throw davError(400, "Bad Request")

  const resource = await loadResource(storage, key)
  if (!resource) throw davError(404, "Not Found")
  const self = renderPropfindResponse(resource, parsed)

  const depth = request.headers.get("Depth") ?? "infinity"
  if (resource.isCollection && !["0", "1", "infinity"].includes(depth))
    throw davError(400, "Bad Request")
  if (!resource.isCollection || depth === "0") {
    const body = MULTISTATUS_OPEN + self + MULTISTATUS_CLOSE
    return xmlResponse(body, 207, {
      "Content-Length": String(new TextEncoder().encode(body).byteLength),
    })
  }

  const prefix = key === "" ? "" : `${key}/`
  if (depth === "1")
    return streamMultistatus(
      self,
      depthOnePages(storage, prefix, parsed, principal)
    )

  const resources = await infinityResources(storage, prefix, principal)
  if (resources === null) return xmlResponse(FINITE_DEPTH_BODY, 403)
  return streamMultistatus(self, chunked(resources, parsed))
}
