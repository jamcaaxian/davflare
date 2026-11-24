/**
 * The agent configuration tree (docs/agents.md), behind MCP `pull` / `push`:
 *
 *   agents/global/{skills|rules|mcp}/…               layer "global"
 *   agents/{agent}/{skills|rules|mcp}/…              layer "agent"     (e.g. cursor)
 *   agents/{agent}/{project}/{skills|rules|mcp}/…    layer "project"   (repo / workspace name)
 *
 * Clients merge the layers project > agent > global (same `rel` ⇒ the more specific layer wins).
 * `mcp.json` files must reference secrets through `${env:…}` placeholders; raw keys are refused.
 * Legacy contract: legacy/functions/_mcpAgent.ts (messages, walk order, layer prefixes).
 */
import type { McpAgentLayer, McpAgentLayoutType, McpPushResult } from "@shared/api/mcp"
import { AGENTS_PREFIX, MAX_TREE_OBJECTS } from "@shared/constants"
import { isInternalKey } from "@shared/paths"
import { contentTypeFromName } from "../../core/contentType"
import { badRequest, conflict } from "../../core/http"
import { isDirectoryMarker, Storage } from "../../core/storage"
import type { Env } from "../../env"
import { compareListNames } from "../files"
import { putFile } from "../uploads"

export const AGENT_LAYOUT_TYPES = ["skills", "rules", "mcp"] as const satisfies readonly McpAgentLayoutType[]
export const AGENT_MERGE_ORDER = ["project", "agent", "global"] as const satisfies readonly McpAgentLayer[]
export const AGENT_MERGE_HINT =
  "When the same rel exists in more than one layer, apply project > agent > global (project wins)."

const AGENT_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/

export interface AgentLayerRef {
  layer: McpAgentLayer
  /** Key prefix with a trailing slash, e.g. `agents/cursor/`. */
  prefix: string
}

export interface AgentPlan {
  /** Only this folder type, or every type. */
  typeFilter: McpAgentLayoutType | null
  /** Walk order: global, then agent, then project. */
  layers: AgentLayerRef[]
}

export interface AgentSelector {
  agent?: string
  project?: string
  type?: string
}

function isLayoutType(value: string): value is McpAgentLayoutType {
  return (AGENT_LAYOUT_TYPES as readonly string[]).includes(value)
}

function agentSlug(raw: string): string {
  const slug = raw.trim().toLowerCase()
  if (!slug) throw badRequest("agent is empty")
  if (slug === "global") throw badRequest("omit agent to use the global layer; 'global' is not an agent slug")
  if (!AGENT_SLUG_RE.test(slug)) throw badRequest("agent must be a lowercase slug like cursor")
  return slug
}

function projectName(raw: string): string {
  const name = raw.trim()
  if (!name) throw badRequest("project is empty")
  if (name.includes("/") || name.includes("\\") || name === "." || name.includes("..")) {
    throw badRequest("project must be a single path segment")
  }
  if (isLayoutType(name)) throw badRequest("project cannot be skills, rules, or mcp")
  return name
}

/** The layers `pull` reads (global first). Throws 400 with the legacy messages. */
export function planAgentLayers(selector: AgentSelector): AgentPlan {
  const typeRaw = (selector.type ?? "").trim().toLowerCase()
  if (typeRaw && !isLayoutType(typeRaw)) throw badRequest("type must be skills, rules, or mcp")
  const agent = selector.agent ? agentSlug(selector.agent) : undefined
  let project: string | undefined
  if (selector.project) {
    if (!agent) throw badRequest("project requires agent")
    project = projectName(selector.project)
  }
  const layers: AgentLayerRef[] = [{ layer: "global", prefix: `${AGENTS_PREFIX}global/` }]
  if (agent) layers.push({ layer: "agent", prefix: `${AGENTS_PREFIX}${agent}/` })
  if (agent && project) layers.push({ layer: "project", prefix: `${AGENTS_PREFIX}${agent}/${project}/` })
  return { typeFilter: typeRaw ? (typeRaw as McpAgentLayoutType) : null, layers }
}

/** The one layer `push` writes into: the most specific one selected. */
export function agentPushTarget(selector: Omit<AgentSelector, "type">): AgentLayerRef {
  const { layers } = planAgentLayers(selector)
  return layers[layers.length - 1]!
}

/** A path relative to a layer root: no leading slash, no `.`/empty segments, never `..`, `\` or the internal tree. */
export function sanitizeAgentRelPath(raw: string): string {
  const parts = raw
    .trim()
    .replace(/^\/+/, "")
    .split("/")
    .filter((part) => part && part !== ".")
  if (parts.length === 0) throw badRequest("path is required")
  if (parts.some((part) => part === ".." || part.includes("\\"))) throw badRequest("path cannot contain '..'")
  const rel = parts.join("/")
  if (isInternalKey(rel)) throw badRequest("禁止写入内部目录", "internal_path")
  return rel
}

/** Davflare keys (`fd_` + hex), or Bearer / X-Api-Key / Authorization values that are not `${env:…}`. */
export function mcpJsonHasRawSecrets(text: string): boolean {
  if (/\bfd_[0-9a-fA-F]{16,}\b/.test(text)) return true
  const bearer = /Bearer\s+(\S+)/gi
  let match: RegExpExecArray | null
  while ((match = bearer.exec(text))) {
    const token = match[1]!.replace(/[,"']+$/g, "")
    if (!/^\$\{env:[^}]+\}/i.test(token)) return true
  }
  if (/"X-Api-Key"\s*:\s*"(?!\$\{env:)[^"]+"/i.test(text)) return true
  if (/"Authorization"\s*:\s*"(?!Bearer \$\{env:)[^"]+"/i.test(text)) return true
  return false
}

/** Refuses an `mcp.json` with raw secrets (400, legacy message prefixed with the path). */
export function assertAgentFileAllowed(rel: string, bytes: Uint8Array): void {
  const base = rel.slice(rel.lastIndexOf("/") + 1)
  if (base.toLowerCase() !== "mcp.json") return
  if (mcpJsonHasRawSecrets(new TextDecoder("utf-8").decode(bytes))) {
    throw badRequest(`${rel}: mcp.json must not contain raw API keys — use \${env:...} placeholders only`)
  }
}

export interface AgentFile {
  layer: McpAgentLayer
  type: McpAgentLayoutType
  /** Relative to the layer root, e.g. `skills/commit/SKILL.md`. */
  rel: string
  key: string
  object: R2Object
}

interface TreeNode {
  files: Map<string, R2Object>
  dirs: Map<string, TreeNode>
}

const newNode = (): TreeNode => ({ files: new Map(), dirs: new Map() })

/**
 * Files under `folder/` in the legacy order: breadth-first, each folder's files by name before its
 * subfolders are visited. A file and a folder with the same name show as the folder (listing rule).
 */
async function walkFolder(storage: Storage, folder: string): Promise<R2Object[]> {
  const root = newNode()
  for await (const object of storage.walk(`${folder}/`, { limit: MAX_TREE_OBJECTS })) {
    const parts = object.key.slice(folder.length + 1).split("/")
    const name = parts.pop()!
    let node = root
    for (const part of parts) {
      if (!part) continue
      let next = node.dirs.get(part)
      if (!next) node.dirs.set(part, (next = newNode()))
      node = next
    }
    if (!name) continue
    if (isDirectoryMarker(object)) {
      if (!node.dirs.has(name)) node.dirs.set(name, newNode())
    } else {
      node.files.set(name, object)
    }
  }
  const files: R2Object[] = []
  const queue: TreeNode[] = [root]
  while (queue.length > 0) {
    const node = queue.shift()!
    const names = [...node.files.keys()].filter((name) => !node.dirs.has(name))
    names.sort((a, b) => compareListNames({ isDir: false, name: a }, { isDir: false, name: b }))
    for (const name of names) files.push(node.files.get(name)!)
    const dirs = [...node.dirs.keys()].sort((a, b) => compareListNames({ isDir: true, name: a }, { isDir: true, name: b }))
    for (const name of dirs) queue.push(node.dirs.get(name)!)
  }
  return files
}

/**
 * Every file of the planned layers: layers global → agent → project, types skills → rules → mcp,
 * breadth-first inside each. Missing folders are skipped; `visible` filters keys (rooted tokens).
 * A file where a type folder should be is a 400 (legacy list error).
 */
export async function listAgentFiles(
  env: Env,
  plan: AgentPlan,
  options: { visible?: (key: string) => boolean } = {}
): Promise<AgentFile[]> {
  const storage = new Storage(env.BUCKET)
  const types = plan.typeFilter ? [plan.typeFilter] : [...AGENT_LAYOUT_TYPES]
  const files: AgentFile[] = []
  for (const { layer, prefix } of plan.layers) {
    for (const type of types) {
      const folder = `${prefix}${type}`
      const objects = await walkFolder(storage, folder)
      if (objects.length === 0) {
        const head = await storage.head(folder)
        if (head && !isDirectoryMarker(head)) throw badRequest("path 是文件，请使用 /api/download 下载", "not_a_directory")
        continue
      }
      for (const object of objects) {
        if (options.visible && !options.visible(object.key)) continue
        files.push({ layer, type, rel: object.key.slice(prefix.length), key: object.key, object })
      }
    }
  }
  return files
}

/**
 * Write files into one layer, replacing same-named files (parents are created). Folders are never
 * overwritten (409). Validate every file (assertAgentFileAllowed, size caps) before calling.
 */
export async function pushAgentFiles(
  env: Env,
  target: AgentLayerRef,
  files: ReadonlyArray<{ rel: string; bytes: Uint8Array }>
): Promise<McpPushResult> {
  const storage = new Storage(env.BUCKET)
  const uploaded: McpPushResult["uploaded"] = []
  for (const file of files) {
    const key = `${target.prefix}${file.rel}`
    const existing = await storage.stat(key)
    if (existing?.kind === "dir") throw conflict("目标已存在且为目录，无法覆盖")
    await putFile(env, {
      key,
      body: file.bytes,
      size: file.bytes.byteLength,
      contentType: contentTypeFromName(file.rel) ?? "application/octet-stream",
    })
    uploaded.push({ key, layer: target.layer })
  }
  return { layer: target.layer, prefix: target.prefix, uploaded }
}
