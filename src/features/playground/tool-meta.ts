/** How the playground groups, labels and badges the tools it receives from `tools/list`. */
import type { McpTool, McpToolAnnotations } from "@shared/api"

import type { MessageKey } from "@/lib/i18n"

import { playgroundMessages } from "./i18n"

export type ToolGroup =
  "files" | "transfer" | "sharing" | "sites" | "agents" | "other"

export const GROUP_ORDER: readonly ToolGroup[] = [
  "files",
  "transfer",
  "sharing",
  "sites",
  "agents",
  "other",
]

const GROUP_OF: Record<string, ToolGroup> = {
  list: "files",
  stat: "files",
  search: "files",
  mkdir: "files",
  move: "files",
  copy: "files",
  delete: "files",
  upload: "transfer",
  download: "transfer",
  zip: "transfer",
  share_create: "sharing",
  share_list: "sharing",
  share_revoke: "sharing",
  trash_list: "sharing",
  trash_restore: "sharing",
  trash_empty: "sharing",
  sites_list: "sites",
  sites_config: "sites",
  sites_delete: "sites",
  publish_site: "sites",
  image_upload: "sites",
  image_list: "sites",
  image_delete: "sites",
  pull: "agents",
  push: "agents",
}

export const GROUP_LABEL: Record<ToolGroup, MessageKey> = {
  files: "playground.groupFiles",
  transfer: "playground.groupTransfer",
  sharing: "playground.groupSharing",
  sites: "playground.groupSites",
  agents: "playground.groupAgents",
  other: "playground.groupOther",
}

/** File-kind tints for each group's icon tile. */
export const GROUP_TONE: Record<ToolGroup, string> = {
  files: "--kind-folder",
  transfer: "--kind-archive",
  sharing: "--kind-image",
  sites: "--kind-code",
  agents: "--kind-doc",
  other: "--kind-other",
}

export function groupOf(name: string): ToolGroup {
  return GROUP_OF[name] ?? "other"
}

/** A localised title for known tools, else the server's. */
export function toolTitle(
  tool: { name: string; title?: string },
  t: (key: MessageKey) => string
): string {
  const key = `tool_${tool.name}`
  if (Object.prototype.hasOwnProperty.call(playgroundMessages, key)) {
    return t(`playground.${key}` as MessageKey)
  }
  return tool.title || tool.name
}

export type ToolBadge =
  "readOnly" | "destructive" | "writes" | "idempotent" | "openWorld"

const DEFAULT_ANNOTATIONS: McpToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
}

/** The kind of tool (read-only / writes / destructive), then extra traits unless `primaryOnly`. */
export function toolBadges(
  annotations: Partial<McpToolAnnotations> | undefined,
  primaryOnly = false
): ToolBadge[] {
  const hints = { ...DEFAULT_ANNOTATIONS, ...annotations }
  const badges: ToolBadge[] = []
  if (hints.readOnlyHint) badges.push("readOnly")
  else badges.push(hints.destructiveHint ? "destructive" : "writes")
  if (primaryOnly) return badges
  if (!hints.readOnlyHint && hints.idempotentHint) badges.push("idempotent")
  if (hints.openWorldHint) badges.push("openWorld")
  return badges
}

export function isWriteTool(tool: Pick<McpTool, "annotations">): boolean {
  return !{ ...DEFAULT_ANNOTATIONS, ...tool.annotations }.readOnlyHint
}

export interface ToolSection {
  group: ToolGroup
  tools: McpTool[]
}

/** Tools by group (catalog order inside a group), filtered by name, title or description. */
export function groupTools(
  tools: readonly McpTool[],
  query: string,
  t: (key: MessageKey) => string
): ToolSection[] {
  const needle = query.trim().toLowerCase()
  const matches = (tool: McpTool) =>
    !needle ||
    [tool.name, tool.title, toolTitle(tool, t), tool.description]
      .filter(Boolean)
      .some((text) => text.toLowerCase().includes(needle))
  return GROUP_ORDER.map((group) => ({
    group,
    tools: tools.filter(
      (tool) => groupOf(tool.name) === group && matches(tool)
    ),
  })).filter((section) => section.tools.length > 0)
}
