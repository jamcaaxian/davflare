/**
 * The extension keeps the owner's WebDAV credentials in `chrome.storage.local` (`davUsername` /
 * `davPassword`, shared with the background script and the bookmark library). Embedded, they are
 * the drive's only authentication: an explicit `Authorization: Basic` header, no cookie session.
 */

export interface Credentials {
  username: string
  password: string
}

export interface ExtCredentialRecord {
  davUsername?: string
  davPassword?: string
}

export const CREDENTIAL_KEYS = ["davUsername", "davPassword"] as const

/** chrome.storage record → credentials; a missing or empty field means signed out. */
export function extRecordToCredentials(
  record: ExtCredentialRecord | undefined | null
): Credentials | null {
  const username = record?.davUsername
  const password = record?.davPassword
  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    !username ||
    !password
  )
    return null
  return { username, password }
}

export function sameCredentials(
  a: Credentials | null,
  b: Credentials | null
): boolean {
  return (
    a === b ||
    (!!a && !!b && a.username === b.username && a.password === b.password)
  )
}

export function credentialsToExtRecord(
  credentials: Credentials | null
): ExtCredentialRecord {
  return credentials
    ? { davUsername: credentials.username, davPassword: credentials.password }
    : {}
}

/** `Authorization: Basic …`, UTF-8 safe (`btoa` alone rejects non-Latin-1 passwords). */
export function basicAuthHeader(credentials: Credentials): string {
  const bytes = new TextEncoder().encode(
    `${credentials.username}:${credentials.password}`
  )
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `Basic ${btoa(binary)}`
}

/** `https://host:port` of the configured instance, or `null` when it is not an http(s) URL. */
export function instanceOrigin(instanceUrl: string): string | null {
  try {
    const url = new URL(instanceUrl)
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.origin
      : null
  } catch {
    return null
  }
}
