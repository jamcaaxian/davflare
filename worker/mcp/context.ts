/**
 * What a tool call runs with, and the access rules every tool applies.
 *
 * Owners pass every check. Tokens:
 * - `readOnly` → every writing tool fails with "This token is read-only" before touching anything;
 * - `root` → keys outside it do not exist for the token: reads answer the tool's "not found" text,
 *   listings leave them out (ancestors of the root stay visible so the root can be reached), and
 *   writes are refused with "This token is limited to another folder".
 */
import type { FeatureFlags } from "@shared/api/config"
import { isWithinRoot } from "@shared/paths"
import {
  canSee,
  principalRoot,
  requireWritable,
  type OwnerPrincipal,
  type TokenPrincipal,
} from "../core/auth"
import { HttpError, notFound } from "../core/http"
import type { Env } from "../env"

export interface ToolContext {
  env: Env
  principal: OwnerPrincipal | TokenPrincipal
  flags: FeatureFlags
  /** Request origin, e.g. `https://drive.example.com` (share URLs). */
  origin: string
  /** Request host (a custom site domain may never equal it). */
  host: string
  /** Run work after the response (trash retention purge). */
  background: (work: Promise<unknown>) => void
}

export function tokenRoot(ctx: ToolContext): string | null {
  return principalRoot(ctx.principal)
}

/** Listed (the key is inside the root, or an ancestor of it). */
export function canList(ctx: ToolContext, key: string): boolean {
  return canSee(ctx.principal, key)
}

/** Inside the root (or no root): its content may be read and changed. */
export function isInside(ctx: ToolContext, key: string): boolean {
  return isWithinRoot(key, tokenRoot(ctx))
}

/** Reading `key`: outside the root it does not exist (`message` is the tool's not-found text). */
export function assertReadable(
  ctx: ToolContext,
  key: string,
  message: string
): void {
  if (!isInside(ctx, key)) throw notFound(message)
}

export function assertWritable(ctx: ToolContext): void {
  requireWritable(ctx.principal)
}

/** Writing at `key`: read-only tokens and keys outside the root are refused. */
export function assertWritableKey(ctx: ToolContext, key: string): void {
  requireWritable(ctx.principal)
  if (!isInside(ctx, key))
    throw new HttpError(
      403,
      "outside_root",
      "This token is limited to another folder"
    )
}
