/**
 * Archive service — CONTRACT STUB. Implemented by the files slice (wave 2).
 * Consumers: /api/archive (files slice), folder shares `/share/{token}?download=1` (sharing slice),
 * MCP `zip` (wave 3).
 *
 * Streams a ZIP without buffering: store mode, UTF-8 names (bit 11), Unix "made by", Info-ZIP
 * extended timestamp (0x5455) and ZIP64 records when any size/offset/count needs them
 * (legacy/functions/api/_zip.ts had no ZIP64). Internal `_$flaredrive$/` keys are never included.
 */
import { notImplemented } from "../../core/http"
import type { Env } from "../../env"

export interface ArchiveStream {
  /** Suggested download name, e.g. `Photos.zip` or `archive.zip`. */
  filename: string
  stream: ReadableStream<Uint8Array>
}

/**
 * Zip one folder (entries relative to the folder, filename `<folder>.zip`) or one file.
 * Throws HttpError 404 when missing, 400 `too_many_objects` over MAX_TREE_OBJECTS.
 */
export async function archiveKey(_env: Env, _key: string): Promise<ArchiveStream> {
  throw notImplemented("archive.archiveKey")
}

/**
 * Zip a multi-selection (files and folders). With `base` (the folder the selection lives in),
 * entry paths are relative to it and the filename is `<base>.zip`; without it entries keep full
 * keys and the filename is `archive.zip` (legacy POST /api/archive semantics).
 */
export async function archiveSelection(_env: Env, _input: { keys: string[]; base?: string }): Promise<ArchiveStream> {
  throw notImplemented("archive.archiveSelection")
}
