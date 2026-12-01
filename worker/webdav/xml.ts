/**
 * DAV properties (live and dead) and PROPFIND / PROPPATCH request parsing.
 *
 * Output keeps the legacy wire format that clients depend on: DAV elements always carry the `d:`
 * prefix (Legado and other clients crash on a default `xmlns="DAV:"`), `fd:thumbnail` lives in the
 * `flaredrive` namespace, `getetag` is the bare R2 etag. Dead properties are stored in the object's
 * customMetadata as `dead_property:{ns}:{name}` → JSON of the parsed element (prefix kept).
 */
import { DOMParser } from "@xmldom/xmldom"
import { META } from "@shared/constants"
import { isDirectoryMarker, logicalMtime } from "../core/storage"
import { escapeXml, resourceHref } from "./context"
import { lockDiscoveryXml, readLocks, SUPPORTED_LOCK_XML } from "./locks"

export const DAV_NAMESPACE = "DAV:"
export const FLAREDRIVE_NAMESPACE = "flaredrive"

/** Live DAV properties whose values are XML, not text. */
const RAW_XML_PROPERTIES = new Set([
  "resourcetype",
  "supportedlock",
  "lockdiscovery",
])

export interface DeadProperty {
  namespaceURI: string
  localName: string
  prefix: string | null
  valueXml: string
}

export type PropfindRequest =
  | { mode: "allprop" }
  | { mode: "propname" }
  | { mode: "prop"; properties: DeadProperty[] }

export interface ProppatchOperation {
  action: "set" | "remove"
  property: DeadProperty
}

/** A resource as PROPFIND/PROPPATCH see it: a stored object, a virtual directory or the root. */
export interface DavResource {
  key: string
  isCollection: boolean
  size: number
  /** creationdate */
  created: Date
  /** getlastmodified (logical mtime) */
  modified: Date
  /** Bare etag; `undefined` for the root, `""` for virtual directories (legacy output). */
  etag: string | undefined
  contentType: string | undefined
  contentLanguage: string | undefined
  /** Legacy: displayname is the stored Content-Disposition. */
  contentDisposition: string | undefined
  customMetadata: Record<string, string>
}

export function resourceFromObject(
  object: R2Object,
  isCollection = isDirectoryMarker(object)
): DavResource {
  return {
    key: object.key,
    isCollection,
    size: object.size,
    created: object.uploaded,
    modified: logicalMtime(object),
    etag: object.etag,
    contentType: object.httpMetadata?.contentType,
    contentLanguage: object.httpMetadata?.contentLanguage,
    contentDisposition: object.httpMetadata?.contentDisposition,
    customMetadata: object.customMetadata ?? {},
  }
}

/**
 * A prefix-only directory. Its time is "now" (legacy): an unknown time must never look older than
 * the content, or a sync client trusting directory times could skip a changed subtree.
 */
export function virtualCollection(key: string, now = new Date()): DavResource {
  return {
    key,
    isCollection: true,
    size: 0,
    created: now,
    modified: now,
    etag: "",
    contentType: "application/x-directory",
    contentLanguage: undefined,
    contentDisposition: undefined,
    customMetadata: {},
  }
}

export function rootCollection(now = new Date()): DavResource {
  return { ...virtualCollection("", now), etag: undefined }
}

/** Live property values in the legacy order (`undefined` = property absent). */
function liveProperties(
  resource: DavResource
): Array<[string, string | undefined]> {
  const locks = readLocks(resource.customMetadata).map((lock) => ({
    ...lock,
    root: resourceHref(resource.key, resource.isCollection),
  }))
  return [
    ["creationdate", resource.created.toUTCString()],
    ["displayname", resource.contentDisposition],
    ["getcontentlanguage", resource.contentLanguage],
    ["getcontentlength", resource.size.toString()],
    [
      "getcontenttype",
      resource.isCollection
        ? "application/x-directory"
        : resource.contentType || "application/octet-stream",
    ],
    ["getetag", resource.etag],
    ["getlastmodified", resource.modified.toUTCString()],
    ["resourcetype", resource.isCollection ? "<d:collection />" : ""],
    ["supportedlock", SUPPORTED_LOCK_XML],
    ["lockdiscovery", locks.length === 0 ? "" : lockDiscoveryXml(locks)],
    ["fd:thumbnail", resource.customMetadata[META.thumbnail]],
  ]
}

export function renderDavProperty(name: string, value: string): string {
  const content = RAW_XML_PROPERTIES.has(name) ? value : escapeXml(value)
  const qualified = name.includes(":") ? name : `d:${name}`
  return `<${qualified}>${content}</${qualified}>`
}

function namespaceDeclaration(property: DeadProperty): string {
  if (property.namespaceURI === "") return ' xmlns=""'
  return property.prefix
    ? ` xmlns:${property.prefix}="${escapeXml(property.namespaceURI)}"`
    : ` xmlns="${escapeXml(property.namespaceURI)}"`
}

function qualifiedName(property: DeadProperty): string {
  return property.prefix
    ? `${property.prefix}:${property.localName}`
    : property.localName
}

export function renderPropertyElement(property: DeadProperty): string {
  const name = qualifiedName(property)
  return `<${name}${namespaceDeclaration(property)}>${property.valueXml}</${name}>`
}

export function renderEmptyPropertyElement(property: DeadProperty): string {
  return `<${qualifiedName(property)}${namespaceDeclaration(property)} />`
}

export function renderPropstat(
  status: string,
  properties: readonly string[]
): string {
  if (properties.length === 0) return ""
  return `
    <d:propstat>
      <d:prop>
        ${properties.join("\n        ")}
      </d:prop>
      <d:status>${status}</d:status>
    </d:propstat>`
}

// —— dead properties ————————————————————————————————————————————————————————

export function deadPropertyKey(
  namespaceURI: string,
  localName: string
): string {
  return `${META.deadPropertyPrefix}${encodeURIComponent(namespaceURI)}:${encodeURIComponent(localName)}`
}

export function readDeadProperty(
  meta: Record<string, string>,
  namespaceURI: string,
  localName: string
): DeadProperty | null {
  const value = meta[deadPropertyKey(namespaceURI, localName)]
  if (value === undefined) return null
  try {
    return JSON.parse(value) as DeadProperty
  } catch {
    return null
  }
}

export function readDeadProperties(
  meta: Record<string, string>
): DeadProperty[] {
  return Object.entries(meta).flatMap(([key, value]) => {
    if (!key.startsWith(META.deadPropertyPrefix)) return []
    try {
      return [JSON.parse(value) as DeadProperty]
    } catch {
      return []
    }
  })
}

function liveValue(
  resource: DavResource | null,
  live: Map<string, string | undefined>,
  property: DeadProperty
): string | undefined {
  if (property.namespaceURI === DAV_NAMESPACE)
    return live.get(property.localName)
  if (
    property.namespaceURI === FLAREDRIVE_NAMESPACE &&
    property.localName === "thumbnail"
  ) {
    return resource?.customMetadata[META.thumbnail]
  }
  return undefined
}

/** One `<d:response>` of a multistatus PROPFIND answer. */
export function renderPropfindResponse(
  resource: DavResource,
  request: PropfindRequest
): string {
  const entries = liveProperties(resource)
  const live = new Map(entries)
  const dead = readDeadProperties(resource.customMetadata)
  const ok: string[] = []
  const missing: string[] = []

  switch (request.mode) {
    case "allprop":
      for (const [name, value] of entries)
        if (value !== undefined) ok.push(renderDavProperty(name, value))
      for (const property of dead) ok.push(renderPropertyElement(property))
      break
    case "propname":
      for (const [name, value] of entries)
        if (value !== undefined) ok.push(renderDavProperty(name, ""))
      for (const property of dead)
        ok.push(renderEmptyPropertyElement({ ...property, valueXml: "" }))
      break
    case "prop":
      for (const property of request.properties) {
        const value = liveValue(resource, live, property)
        if (value !== undefined) {
          ok.push(
            property.namespaceURI === DAV_NAMESPACE
              ? renderDavProperty(property.localName, value)
              : renderPropertyElement({
                  ...property,
                  valueXml: escapeXml(value),
                })
          )
          continue
        }
        const stored = readDeadProperty(
          resource.customMetadata,
          property.namespaceURI,
          property.localName
        )
        if (stored) ok.push(renderPropertyElement(stored))
        else
          missing.push(
            renderEmptyPropertyElement({ ...property, valueXml: "" })
          )
      }
      break
  }

  return `
  <d:response>
    <d:href>${escapeXml(resourceHref(resource.key, resource.isCollection))}</d:href>${renderPropstat("HTTP/1.1 200 OK", ok)}${renderPropstat("HTTP/1.1 404 Not Found", missing)}
  </d:response>`
}

export const MULTISTATUS_OPEN = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:fd="${FLAREDRIVE_NAMESPACE}">`
export const MULTISTATUS_CLOSE = "\n</d:multistatus>\n"

// —— request parsing ————————————————————————————————————————————————————————

interface XmlNode {
  firstChild: XmlNode | null
  nextSibling: XmlNode | null
  nodeType: number
  toString(): string
}

interface XmlElement extends XmlNode {
  localName: string
  namespaceURI: string | null
  prefix: string | null
}

const ELEMENT_NODE = 1

function serializeChildren(node: XmlNode): string {
  let xml = ""
  for (let child = node.firstChild; child !== null; child = child.nextSibling)
    xml += child.toString()
  return xml
}

function childElements(element: XmlNode): XmlElement[] {
  const children: XmlElement[] = []
  for (
    let child = element.firstChild;
    child !== null;
    child = child.nextSibling
  ) {
    if (child.nodeType === ELEMENT_NODE) children.push(child as XmlElement)
  }
  return children
}

function elementProperty(element: XmlElement): DeadProperty | null {
  // A prefixed element whose prefix is not bound to a namespace is not a valid property name.
  if (element.prefix && !element.namespaceURI) return null
  return {
    namespaceURI: element.namespaceURI ?? "",
    localName: element.localName,
    prefix: element.prefix,
    valueXml: serializeChildren(element),
  }
}

function parseXml(body: string): XmlElement | null {
  const errors: string[] = []
  const document = new DOMParser({
    errorHandler: {
      warning: () => undefined,
      error: (message: string) => errors.push(message),
      fatalError: (message: string) => errors.push(message),
    },
  }).parseFromString(body, "application/xml")
  if (errors.length > 0 || !document?.documentElement) return null
  return document.documentElement as unknown as XmlElement
}

/** Empty body ⇒ allprop. Returns null for malformed or unsupported bodies (→ 400). */
export function parsePropfindRequest(body: string): PropfindRequest | null {
  if (body.trim() === "") return { mode: "allprop" }
  const root = parseXml(body)
  if (!root || root.localName.toLowerCase() !== "propfind") return null
  const children = childElements(root)
  if (children.some((child) => child.localName.toLowerCase() === "propname"))
    return { mode: "propname" }
  const prop = children.find(
    (child) => child.localName.toLowerCase() === "prop"
  )
  if (prop) {
    const properties = childElements(prop).map(elementProperty)
    if (properties.some((property) => property === null)) return null
    return { mode: "prop", properties: properties as DeadProperty[] }
  }
  if (children.some((child) => child.localName.toLowerCase() === "allprop"))
    return { mode: "allprop" }
  return null
}

export function parseProppatchRequest(
  body: string
): ProppatchOperation[] | null {
  const root = parseXml(body)
  if (!root || root.localName.toLowerCase() !== "propertyupdate") return null
  const operations: ProppatchOperation[] = []
  for (const actionElement of childElements(root)) {
    const action = actionElement.localName.toLowerCase()
    if (action !== "set" && action !== "remove") continue
    const prop = childElements(actionElement).find(
      (child) => child.localName.toLowerCase() === "prop"
    )
    if (!prop) continue
    for (const element of childElements(prop)) {
      const property = elementProperty(element)
      if (!property) return null
      operations.push({ action, property })
    }
  }
  return operations
}
