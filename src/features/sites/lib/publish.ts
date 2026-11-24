import type {
  AlbumPayload,
  BatchCopyResponse,
  BookshelfPayload,
  DirPlanResponse,
  DocsPlanResponse,
  DownloadsPayload,
  GeneratedPublishResponse,
  NavPayload,
  PodcastPayload,
  PublishFinishResponse,
  PublishFolderResponse,
  SiteLang,
  SitesPostBody,
} from "@shared/api"
import { SITE_PUBLISH_BATCH_MAX } from "@shared/sites/rules"

import { isApiError } from "@/lib/api"

import { sitesApi } from "../api"
import {
  desiredPageName,
  type DocsPrepared,
  type DocsMarkdown,
  renderDocsSite,
} from "./docs"
import type { PublishEvent } from "./publish-state"

/** The one-shot publishes: request bodies per kind (what the dialogs assemble). */
export interface GeneratedOptions {
  lang: SiteLang
  title: string
  description?: string
  readmeKey?: string | null
  includeOriginals?: boolean
}

export function folderBody(slug: string, source: string): SitesPostBody {
  return { slug, source }
}

export function albumBody(
  slug: string,
  files: readonly string[],
  o: GeneratedOptions
): SitesPostBody {
  const album: AlbumPayload = {
    lang: o.lang,
    title: o.title || undefined,
    files: [...files],
  }
  if (o.includeOriginals) album.includeOriginals = true
  return { slug, album }
}

export function podcastBody(
  slug: string,
  files: readonly string[],
  o: GeneratedOptions
): SitesPostBody {
  const podcast: PodcastPayload = {
    lang: o.lang,
    title: o.title || undefined,
    description: o.description?.trim() || undefined,
    files: [...files],
  }
  return { slug, podcast }
}

export function downloadsBody(
  slug: string,
  files: readonly string[],
  o: GeneratedOptions
): SitesPostBody {
  const downloads: DownloadsPayload = {
    lang: o.lang,
    title: o.title || undefined,
    files: [...files],
    readmeKey: o.readmeKey || undefined,
  }
  return { slug, downloads }
}

export function bookshelfBody(
  slug: string,
  files: readonly string[],
  o: GeneratedOptions
): SitesPostBody {
  const bookshelf: BookshelfPayload = {
    lang: o.lang,
    title: o.title || undefined,
    files: [...files],
  }
  return { slug, bookshelf }
}

export function navBody(
  slug: string,
  groups: NavPayload["groups"],
  o: Pick<GeneratedOptions, "lang" | "title">
): SitesPostBody {
  return { slug, nav: { lang: o.lang, title: o.title || undefined, groups } }
}

export type PublishResponse =
  PublishFolderResponse | GeneratedPublishResponse | PublishFinishResponse

/* ---------------------------------------------------------------------------------------------- */
/* Staged publishes                                                                                */

export type Post = <T>(body: SitesPostBody, signal?: AbortSignal) => Promise<T>

export interface StagedContext<R> {
  slug: string
  signal: AbortSignal
  emit: (event: PublishEvent<R>) => void
  /** Defaults to the real API; tests inject a fake. */
  post?: Post
  /** Items per request (the server caps it at its own `batchMax`). */
  batchSize?: number
}

function isAbort(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === "AbortError"
}

function messageOf(error: unknown): string {
  if (isApiError(error)) return error.message
  return error instanceof Error && error.message
    ? error.message
    : "Publish failed"
}

/** Reports a thrown error as `canceled` (our abort) or `failed`. */
function settle<R>(
  error: unknown,
  emit: (event: PublishEvent<R>) => void
): void {
  emit(
    isAbort(error)
      ? { type: "canceled" }
      : { type: "failed", error: messageOf(error) }
  )
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size))
  return out
}

const DEFAULT_BATCH = 50

/**
 * Public directory: plan (server lists the folder, checks limits, allocates names) → copy in
 * batches → finish (index page + manifest). Cancel is honoured between requests.
 */
export async function runDirPublish(
  ctx: StagedContext<PublishFinishResponse> & {
    source: string
    lang: SiteLang
    title: string
  }
): Promise<void> {
  const post = ctx.post ?? sitesApi.post
  const { slug, signal, emit } = ctx
  emit({ type: "start" })
  try {
    const plan = await post<DirPlanResponse>(
      {
        slug,
        dir: {
          phase: "plan",
          source: ctx.source,
          lang: ctx.lang,
          title: ctx.title || undefined,
        },
      },
      signal
    )
    emit({ type: "planned", total: plan.files.length })
    const size = Math.max(
      1,
      Math.min(
        ctx.batchSize ?? DEFAULT_BATCH,
        plan.batchMax || SITE_PUBLISH_BATCH_MAX
      )
    )
    let done = 0
    for (const files of chunks(plan.files, size)) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError")
      await post<BatchCopyResponse>(
        { slug, dir: { phase: "copy", planId: plan.planId, files } },
        signal
      )
      done += files.length
      emit({ type: "progress", done })
    }
    if (signal.aborted) throw new DOMException("Aborted", "AbortError")
    emit({ type: "finishing" })
    const result = await post<PublishFinishResponse>(
      { slug, dir: { phase: "finish", planId: plan.planId } },
      signal
    )
    emit({ type: "done", result })
  } catch (error) {
    settle(error, emit)
  }
}

/** Pages are sent in groups bounded by count and bytes (a request body has a size limit). */
export const DOCS_PUT_BATCH_BYTES = 4 * 1024 * 1024

export function chunkPages(
  pages: readonly { name: string; html: string }[],
  maxItems: number,
  maxBytes = DOCS_PUT_BATCH_BYTES
): { name: string; html: string }[][] {
  const encoder = new TextEncoder()
  const batches: { name: string; html: string }[][] = []
  let current: { name: string; html: string }[] = []
  let bytes = 0
  for (const page of pages) {
    const size = encoder.encode(page.html).length
    if (
      current.length &&
      (current.length >= maxItems || bytes + size > maxBytes)
    ) {
      batches.push(current)
      current = []
      bytes = 0
    }
    current.push(page)
    bytes += size
  }
  if (current.length) batches.push(current)
  return batches
}

/**
 * Docs site: plan (names for pages and assets) → copy images → put pages (index last, so an
 * interrupted publish never leaves an index pointing at half a site) → finish.
 */
export async function runDocsPublish(
  ctx: StagedContext<PublishFinishResponse> & {
    prepared: DocsPrepared
    lang: SiteLang
    title: string
    /** Rendering is injectable for tests. */
    render?: typeof renderDocsSite
  }
): Promise<void> {
  const post = ctx.post ?? sitesApi.post
  const render = ctx.render ?? renderDocsSite
  const { slug, signal, emit, prepared } = ctx
  emit({ type: "start" })
  try {
    const plan = await post<DocsPlanResponse>(
      {
        slug,
        docs: {
          phase: "plan",
          pages: prepared.docs.map(desiredPageName),
          sources: prepared.docs.map((doc) => doc.key),
          images: prepared.images.map((image) => image.key),
          lang: ctx.lang,
          title: ctx.title || undefined,
        },
      },
      signal
    )
    if (
      plan.pages.length !== prepared.docs.length ||
      plan.images.length !== prepared.images.length
    ) {
      throw new Error("The server planned a different set of files")
    }
    const imageRels = new Map(
      prepared.images.map((image, index) => [image.key, plan.images[index]!])
    )
    const site = render(prepared.md as DocsMarkdown, {
      lang: ctx.lang,
      title: ctx.title,
      docs: prepared.docs,
      pageNames: plan.pages,
      byRef: prepared.byRef,
      imageRels,
    })
    const size = Math.max(
      1,
      Math.min(
        ctx.batchSize ?? DEFAULT_BATCH,
        plan.batchMax || SITE_PUBLISH_BATCH_MAX
      )
    )
    const total = plan.images.length + site.pages.length + 1
    emit({ type: "planned", total })
    let done = 0
    const check = () => {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError")
    }
    for (const files of chunks(plan.images, size)) {
      check()
      await post(
        { slug, docs: { phase: "copy", planId: plan.planId, files } },
        signal
      )
      done += files.length
      emit({ type: "progress", done })
    }
    for (const pages of [
      ...chunkPages(site.pages, size),
      [{ name: "index.html", html: site.index }],
    ]) {
      check()
      await post(
        { slug, docs: { phase: "put", planId: plan.planId, pages } },
        signal
      )
      done += pages.length
      emit({ type: "progress", done })
    }
    check()
    emit({ type: "finishing" })
    const result = await post<PublishFinishResponse>(
      { slug, docs: { phase: "finish", planId: plan.planId } },
      signal
    )
    emit({ type: "done", result })
  } catch (error) {
    settle(error, emit)
  }
}
