import { R2_KEYS } from "@shared/constants"
import { TtlCache } from "./cache"

/** Host header without port, lower case, no trailing dot. */
export function requestHost(request: Request): string {
  const raw = request.headers.get("Host") || new URL(request.url).host
  return normalizeSitesHost(raw.split(":")[0])
}

/** Legacy `normalizeSitesHost`: trim, lower-case, drop a trailing dot. */
export function normalizeSitesHost(raw: string | undefined | null): string {
  return (raw || "").trim().toLowerCase().replace(/\.$/, "")
}

export function isSitesHost(
  host: string,
  sitesHost: string | undefined | null
): boolean {
  const want = normalizeSitesHost(sitesHost)
  if (!want) return false
  return normalizeSitesHost(host.split(":")[0]) === want
}

/** Strip scheme/path/port/trailing dot; lower-case. Empty when unusable. */
export function normalizeHostname(raw: string | undefined | null): string {
  let value = (raw || "").trim().toLowerCase()
  if (!value) return ""
  value = value.replace(/^https?:\/\//, "")
  value = value.split("/")[0] || ""
  value = value.split(":")[0] || ""
  return value.replace(/\.$/, "")
}

const HOSTNAME_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/

/** DNS hostname with at least two labels. Rejects IPs, empty and over-long names. */
export function isValidHostname(raw: string): boolean {
  const host = normalizeHostname(raw)
  if (!host || host.length > 253 || IPV4_RE.test(host)) return false
  const labels = host.split(".")
  if (labels.length < 2) return false
  return labels.every((label) => HOSTNAME_LABEL_RE.test(label))
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/

export function isValidSlug(slug: string): boolean {
  return SLUG_RE.test(slug)
}

export function siteHostnameKey(hostname: string): string {
  return `${R2_KEYS.siteHostnames}${normalizeHostname(hostname)}`
}

/** Custom-domain → site slug, cached per isolate for 60 s including negative results. */
const hostnameCache = new TtlCache<string, string | null>(60_000, 500)

export async function lookupCustomSiteSlug(
  bucket: R2Bucket,
  host: string
): Promise<string | null> {
  const hostname = normalizeHostname(host)
  if (!hostname || !isValidHostname(hostname)) return null
  return hostnameCache.getOrLoad(hostname, async () => {
    const object = await bucket.get(siteHostnameKey(hostname))
    if (object === null) return null
    const slug = (await object.text()).trim().toLowerCase()
    return isValidSlug(slug) ? slug : null
  })
}

/** Call after writing or deleting a hostname mapping (same isolate sees it immediately). */
export function invalidateCustomSiteSlug(host: string): void {
  hostnameCache.delete(normalizeHostname(host))
}
