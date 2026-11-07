/**
 * Uploads service — CONTRACT STUB. Implemented by the files slice (wave 2).
 * The ONE implementation of single-request and multipart uploads, shared by `/api/upload`
 * (files slice), WebDAV PUT and the WebDAV `?uploads` extension (webdav slice), collect uploads
 * (sharing slice, for the final copy) and MCP (wave 3).
 *
 * Rules: bodies are streamed into R2 (never buffered unless small); `mtime` becomes
 * `customMetadata.mtime`; `thumbnail` (a v1 digest, see storage.isValidThumbnailDigest) is stored as
 * `customMetadata.thumbnail` and registers a ref marker under `_$flaredrive$/thumbnails/refs/…`;
 * parents are ensured unless `ensureParents: false`.
 */
import { notImplemented } from "../../core/http"
import type { Env } from "../../env"

export type UploadBody = ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView | string | Blob

export interface PutFileInput {
  key: string
  body: UploadBody
  /** Byte length; required for streams that do not carry a known length (e.g. Finder's chunked PUT). */
  size?: number
  contentType?: string
  /** Logical modification time (ms epoch). */
  mtime?: number
  /** v1 thumbnail digest to attach. */
  thumbnail?: string
  onlyIf?: R2Conditional | Headers
  /** Default true. */
  ensureParents?: boolean
}

export async function putFile(_env: Env, _input: PutFileInput): Promise<R2Object> {
  throw notImplemented("uploads.putFile")
}

export interface CreateMultipartInput {
  key: string
  contentType?: string
  mtime?: number
  thumbnail?: string
}

export async function createMultipart(_env: Env, _input: CreateMultipartInput): Promise<{ key: string; uploadId: string }> {
  throw notImplemented("uploads.createMultipart")
}

export interface UploadPartInput {
  key: string
  uploadId: string
  partNumber: number
  body: UploadBody
  size?: number
}

export async function uploadPart(_env: Env, _input: UploadPartInput): Promise<R2UploadedPart> {
  throw notImplemented("uploads.uploadPart")
}

export async function completeMultipart(
  _env: Env,
  _input: { key: string; uploadId: string; parts: R2UploadedPart[] }
): Promise<R2Object> {
  throw notImplemented("uploads.completeMultipart")
}

export async function abortMultipart(_env: Env, _input: { key: string; uploadId: string }): Promise<void> {
  throw notImplemented("uploads.abortMultipart")
}
