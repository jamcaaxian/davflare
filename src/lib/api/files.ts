import type {
  ArchiveRequest,
  BackupResponse,
  CopyResponse,
  CountsResponse,
  DeleteResponse,
  FileLinkResponse,
  ListResponse,
  MkdirResponse,
  RenameRequest,
  RenameResponse,
  SearchResponse,
  StatResponse,
} from "@shared/api"

import { apiFetch, apiJson } from "./client"

export interface ListPageParams {
  /** Folder key ("" = root). */
  path: string
  limit?: number
  cursor?: string
  /** Include photo-index `media` per item. */
  media?: boolean
  signal?: AbortSignal
}

export const filesApi = {
  list({ path, limit, cursor, media, signal }: ListPageParams) {
    return apiJson<ListResponse>("/api/list", {
      query: { path, limit, cursor, media },
      signal,
    })
  },

  stat(path: string, signal?: AbortSignal) {
    return apiJson<StatResponse>("/api/stat", { query: { path }, signal })
  },

  /** A short-lived, read-only URL path for one file (owner; see worker/core/auth/fileLinks.ts). */
  fileLink(path: string, signal?: AbortSignal) {
    return apiJson<FileLinkResponse>("/api/file-link", {
      query: { path },
      signal,
    })
  },

  mkdir(path: string) {
    return apiJson<MkdirResponse>("/api/mkdir", {
      method: "POST",
      json: { path },
    })
  },

  rename(body: RenameRequest) {
    return apiJson<RenameResponse>("/api/rename", {
      method: "POST",
      json: body,
    })
  },

  copy(body: RenameRequest) {
    return apiJson<CopyResponse>("/api/copy", { method: "POST", json: body })
  },

  /** `soft` (default) moves into the trash. */
  remove(path: string, { soft = true }: { soft?: boolean } = {}) {
    return apiJson<DeleteResponse>("/api/delete", {
      method: "DELETE",
      query: { path, soft },
    })
  },

  backup(path: string) {
    return apiJson<BackupResponse>("/api/backup", {
      method: "POST",
      query: { path },
    })
  },

  /** `match` defaults to `filename` (substring of the file name, what the search box wants). */
  search(params: {
    q: string
    limit?: number
    cursor?: string
    prefix?: string
    match?: "name" | "filename"
    signal?: AbortSignal
  }) {
    const { signal, match = "filename", ...query } = params
    return apiJson<SearchResponse>("/api/search", {
      query: { ...query, match },
      signal,
    })
  },

  counts(paths: string[]) {
    return apiJson<CountsResponse>("/api/counts", {
      method: "POST",
      json: { paths },
    })
  },

  /** Streams a zip; the caller decides how to save it. */
  archive(body: ArchiveRequest, signal?: AbortSignal) {
    return apiFetch("/api/archive", {
      method: "POST",
      json: body,
      headers: { Accept: "application/zip" },
      signal,
    })
  },
}
