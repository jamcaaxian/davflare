/**
 * Multipart resume records, keyed by a file fingerprint. After a reload the `File` object is gone,
 * but when the user picks the same file again (same target, name, size and mtime) the upload
 * continues with the parts the server already has. R2 drops unfinished multipart uploads after a
 * week, so records older than six days are pruned.
 */

export interface ResumeRecord {
  fingerprint: string
  key: string
  uploadId: string
  partSize: number
  size: number
  /** `[partNumber, etag]` pairs already stored on the server. */
  parts: Array<[number, string]>
  updatedAt: number
}

export interface ResumeStore {
  get(fingerprint: string): Promise<ResumeRecord | null>
  put(record: ResumeRecord): Promise<void>
  delete(fingerprint: string): Promise<void>
}

export const RESUME_MAX_AGE_MS = 6 * 24 * 60 * 60 * 1000

export function fingerprint(key: string, file: File): string {
  return [key, file.name, file.size, file.lastModified].join("\n")
}

export function memoryResumeStore(): ResumeStore {
  const records = new Map<string, ResumeRecord>()
  return {
    async get(id) {
      return records.get(id) ?? null
    },
    async put(record) {
      records.set(record.fingerprint, record)
    },
    async delete(id) {
      records.delete(id)
    },
  }
}

const DB_NAME = "davflare-transfers"
const STORE = "multipart"

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** IndexedDB-backed store; silently degrades to memory when IndexedDB is unavailable or broken. */
export function indexedDbResumeStore(
  now: () => number = Date.now
): ResumeStore {
  const fallback = memoryResumeStore()
  let database: Promise<IDBDatabase | null> | null = null

  const open = (): Promise<IDBDatabase | null> => {
    database ??= new Promise<IDBDatabase | null>((resolve) => {
      if (typeof indexedDB === "undefined") {
        resolve(null)
        return
      }
      try {
        const request = indexedDB.open(DB_NAME, 1)
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(STORE)) {
            request.result.createObjectStore(STORE, { keyPath: "fingerprint" })
          }
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => resolve(null)
        request.onblocked = () => resolve(null)
      } catch {
        resolve(null)
      }
    }).then(async (db) => {
      if (db) await prune(db).catch(() => undefined)
      return db
    })
    return database
  }

  const prune = async (db: IDBDatabase) => {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE)
    const all = (await promisify(store.getAll())) as ResumeRecord[]
    const cutoff = now() - RESUME_MAX_AGE_MS
    const tx = db.transaction(STORE, "readwrite").objectStore(STORE)
    await Promise.all(
      all
        .filter((record) => record.updatedAt < cutoff)
        .map((record) => promisify(tx.delete(record.fingerprint)))
    )
  }

  return {
    async get(id) {
      const db = await open()
      if (!db) return fallback.get(id)
      try {
        const record = (await promisify(
          db.transaction(STORE).objectStore(STORE).get(id)
        )) as ResumeRecord | undefined
        if (!record || record.updatedAt < now() - RESUME_MAX_AGE_MS) return null
        return record
      } catch {
        return fallback.get(id)
      }
    },
    async put(record) {
      const db = await open()
      if (!db) return fallback.put(record)
      try {
        await promisify(
          db.transaction(STORE, "readwrite").objectStore(STORE).put(record)
        )
      } catch {
        await fallback.put(record)
      }
    },
    async delete(id) {
      const db = await open()
      if (!db) return fallback.delete(id)
      try {
        await promisify(
          db.transaction(STORE, "readwrite").objectStore(STORE).delete(id)
        )
      } catch {
        await fallback.delete(id)
      }
    },
  }
}
