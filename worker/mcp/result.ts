/**
 * Tool outcomes and the legacy result shape: one text block (the Open API JSON body, compact, or
 * an error text) with `isError: true` for failures. Argument helpers keep legacy's lenient parsing
 * (wrong types fall back to defaults instead of failing the call).
 */
import { MCP_MAX_BYTES, type McpToolResult } from "@shared/api/mcp"

export type ToolOutput = { json: unknown } | { text: string; isError?: boolean }

/** A tool failure with a fixed message (validation texts from legacy). */
export class ToolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ToolError"
  }
}

export const jsonOutput = (value: unknown): ToolOutput => ({ json: value })
/** Legacy text for an empty 204 response of the wrapped Open API call. */
export const noContentOutput = (): ToolOutput => ({ text: "HTTP 204" })
export const errorOutput = (message: string): ToolOutput => ({
  text: message,
  isError: true,
})

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Serialise a tool outcome. `structured` (protocol 2025-06-18+) adds `structuredContent` for object
 * results; large payloads (file contents) are not sent twice.
 */
export function toToolResult(
  output: ToolOutput,
  structured: boolean
): McpToolResult {
  if ("json" in output) {
    const text = JSON.stringify(output.json)
    const result: McpToolResult = { content: [{ type: "text", text }] }
    if (
      structured &&
      isPlainObject(output.json) &&
      text.length <= MCP_MAX_BYTES
    )
      result.structuredContent = output.json
    return result
  }
  const result: McpToolResult = {
    content: [{ type: "text", text: output.text }],
  }
  if (output.isError) result.isError = true
  return result
}

/* ------------------------------------------------------------------------------------------ */
/* Arguments                                                                                   */

export type ToolArgs = Record<string, unknown>

export function str(args: ToolArgs, name: string, fallback = ""): string {
  const value = args[name]
  return typeof value === "string" ? value : fallback
}

export function optionalString(
  args: ToolArgs,
  name: string
): string | undefined {
  const value = args[name]
  return typeof value === "string" ? value : undefined
}

export function optionalNumber(
  args: ToolArgs,
  name: string
): number | undefined {
  const value = args[name]
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

export function optionalBoolean(
  args: ToolArgs,
  name: string
): boolean | undefined {
  const value = args[name]
  return typeof value === "boolean" ? value : undefined
}

export function has(args: ToolArgs, name: string): boolean {
  return Object.prototype.hasOwnProperty.call(args, name)
}

/**
 * Read a (possibly ~33 MB base64) string argument and drop it from `args`, so the decoded bytes are
 * the only large copy held while the tool writes them.
 */
export function takeString(args: ToolArgs, name: string): string {
  const value = str(args, name)
  args[name] = ""
  return value
}

/** A required non-empty string argument (`<name> is required`). */
export function required(args: ToolArgs, name: string, label = name): string {
  const value = str(args, name)
  if (!value) throw new ToolError(`${label} is required`)
  return value
}
