import {
  CREDENTIAL_KEYS,
  credentialsToExtRecord,
  extRecordToCredentials,
  type Credentials,
} from "./credentials"

/** The few `chrome.*` APIs the embed uses (the project does not depend on @types/chrome). */
export interface ChromeLike {
  storage?: {
    local: {
      get(keys: string | string[]): Promise<Record<string, unknown>>
      set(items: Record<string, unknown>): Promise<void>
      remove(keys: string | string[]): Promise<void>
    }
    onChanged?: {
      addListener(
        listener: (
          changes: Record<string, { newValue?: unknown }>,
          area: string
        ) => void
      ): void
      removeListener(
        listener: (
          changes: Record<string, { newValue?: unknown }>,
          area: string
        ) => void
      ): void
    }
  }
  permissions?: {
    contains(request: { origins: string[] }): Promise<boolean>
    request(request: { origins: string[] }): Promise<boolean>
  }
}

export function getChrome(): ChromeLike | undefined {
  return (globalThis as { chrome?: ChromeLike }).chrome
}

/** Where credentials come from and go back to. `chrome.storage.local` is the source of truth. */
export interface CredentialStore {
  read(): Promise<Credentials | null>
  write(credentials: Credentials): Promise<void>
  clear(): Promise<void>
}

export function chromeCredentialStore(
  chromeApi: ChromeLike | undefined = getChrome()
): CredentialStore {
  const local = chromeApi?.storage?.local
  return {
    async read() {
      if (!local) return null
      return extRecordToCredentials(
        (await local.get([...CREDENTIAL_KEYS])) as never
      )
    },
    async write(credentials) {
      await local?.set(
        credentialsToExtRecord(credentials) as Record<string, unknown>
      )
    },
    async clear() {
      await local?.remove([...CREDENTIAL_KEYS])
    },
  }
}

/** Calls `onChange` when the saved credentials change in chrome.storage.local; returns the unsubscribe. */
export function watchStoredCredentials(
  onChange: () => void,
  chromeApi: ChromeLike | undefined = getChrome()
): () => void {
  const events = chromeApi?.storage?.onChanged
  if (!events) return () => {}
  const listener = (changes: Record<string, unknown>, area: string) => {
    if (area === "local" && CREDENTIAL_KEYS.some((key) => key in changes))
      onChange()
  }
  events.addListener(listener)
  return () => events.removeListener(listener)
}
