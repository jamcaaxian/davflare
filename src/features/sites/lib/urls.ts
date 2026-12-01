import { siteHostnameUrl, siteUrl } from "@shared/sites/rules"

export { siteHostnameUrl, siteUrl }

/** Public address of a site: its own domain when one is bound, else `https://<SITES_HOST>/<slug>/`. */
export function publicUrl(
  site: { slug: string; hostname?: string | null },
  sitesHost: string | null | undefined
): string | null {
  return siteHostnameUrl(site.hostname) ?? siteUrl(sitesHost, site.slug)
}

export function podcastFeedUrl(
  sitesHost: string | null | undefined,
  slug: string
): string | null {
  const base = siteUrl(sitesHost, slug)
  return base ? `${base}feed.xml` : null
}

/** Same normalisation as the server: no scheme, path, port or trailing dot; lower-case. */
export function normalizeHostname(raw: string): string {
  let value = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
  value = (value.split("/")[0] ?? "").split(":")[0] ?? ""
  return value.replace(/\.$/, "")
}

const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/

/** What is wrong with a custom domain input (mirrors the server's checks), or null. */
export function hostnameProblem(
  raw: string,
  sitesHost: string | null
): "invalid" | "same-as-sites" | null {
  const host = normalizeHostname(raw)
  if (!raw.trim()) return null
  if (!host || host.length > 253 || IPV4_RE.test(host)) return "invalid"
  const labels = host.split(".")
  if (labels.length < 2 || !labels.every((label) => LABEL_RE.test(label)))
    return "invalid"
  if (sitesHost && host === normalizeHostname(sitesHost)) return "same-as-sites"
  return null
}
