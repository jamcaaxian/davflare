/**
 * Type-only shim for `@xmldom/xmldom`, mapped through `paths` in tsconfig.worker.json.
 *
 * The package's own typings start with `/// <reference lib="dom" />`, which drags the browser DOM
 * library into the Worker project and shadows Workers runtime types (`caches.default`,
 * `crypto.DigestStream`, BufferSource…). The bundler still uses the real package; this file only
 * describes the surface worker/webdav/xml.ts touches (it brings its own structural node types).
 */
export interface ErrorHandler {
  warning?: (message: string) => void
  error?: (message: string) => void
  fatalError?: (message: string) => void
}

export interface ParsedDocument {
  readonly documentElement: unknown
}

export class DOMParser {
  constructor(options?: { errorHandler?: ErrorHandler; locator?: object })
  parseFromString(source: string, mimeType: string): ParsedDocument | undefined
}
