/**
 * A form model from a tool's `inputSchema` (the subset the catalog uses: strings, enums, numbers,
 * booleans, string arrays, nested objects). Pure functions over an `args` object, which stays the
 * single source of truth for both the form and the JSON editor.
 */
import type { McpJsonSchema, McpTool } from "@shared/api"

export type FieldKind =
  "text" | "multiline" | "number" | "boolean" | "enum" | "lines" | "json"

export interface FormField {
  name: string
  kind: FieldKind
  required: boolean
  description?: string
  defaultValue?: unknown
  options?: readonly string[]
  min?: number
  max?: number
  /** Keys, tokens and ids read better in a monospace font. */
  mono: boolean
  /** A content field next to an `encoding` field: can be filled from a local file (base64). */
  acceptsFile: boolean
}

export type Args = Record<string, unknown>

const MONO_FIELDS = new Set([
  "path",
  "from",
  "to",
  "source",
  "token",
  "id",
  "cursor",
  "slug",
  "trashKey",
  "agent",
  "project",
])

function kindOf(name: string, schema: McpJsonSchema): FieldKind {
  if (schema.type === "string") {
    if (schema.enum?.length) return "enum"
    return name === "content" ? "multiline" : "text"
  }
  if (schema.type === "number") return "number"
  if (schema.type === "boolean") return "boolean"
  if (schema.type === "array" && schema.items?.type === "string") return "lines"
  return "json"
}

export function fieldsOf(tool: Pick<McpTool, "inputSchema">): FormField[] {
  const properties = tool.inputSchema.properties ?? {}
  const required = new Set(tool.inputSchema.required ?? [])
  return Object.entries(properties).map(([name, schema]) => {
    const kind = kindOf(name, schema)
    return {
      name,
      kind,
      required: required.has(name),
      description: schema.description,
      defaultValue: schema.default,
      options: schema.enum,
      min: schema.minimum,
      max: schema.maximum,
      mono: MONO_FIELDS.has(name),
      acceptsFile: kind === "multiline" && "encoding" in properties,
    }
  })
}

function emptyValue(field: FormField): unknown {
  switch (field.kind) {
    case "boolean":
      return false
    case "lines":
      return []
    case "json":
      return []
    case "number":
      return undefined
    default:
      return ""
  }
}

/** Required fields start empty so the JSON view shows what to fill in; optional ones are left out. */
export function initialArgs(tool: Pick<McpTool, "inputSchema">): Args {
  const args: Args = {}
  for (const field of fieldsOf(tool)) {
    if (!field.required) continue
    const value = emptyValue(field)
    if (value !== undefined) args[field.name] = value
  }
  return args
}

/** What an input shows for a field. */
export function fieldText(args: Args, field: FormField): string {
  const value = args[field.name]
  if (value === undefined || value === null) return ""
  if (field.kind === "lines")
    return Array.isArray(value) ? value.map(String).join("\n") : String(value)
  if (field.kind === "json") return JSON.stringify(value, null, 2)
  return typeof value === "string" ? value : String(value)
}

function without(args: Args, name: string): Args {
  const next = { ...args }
  delete next[name]
  return next
}

/** Apply an input's raw text (or a switch's boolean) to `args`. Empty optional values are dropped. */
export function setFieldValue(
  args: Args,
  field: FormField,
  raw: string | boolean
): Args {
  if (field.kind === "boolean") return { ...args, [field.name]: raw === true }
  const text = String(raw)
  if (field.kind === "number") {
    const value = Number(text)
    return text.trim() === "" || !Number.isFinite(value)
      ? without(args, field.name)
      : { ...args, [field.name]: value }
  }
  if (field.kind === "lines") {
    const lines = text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
    return lines.length === 0 && !field.required
      ? without(args, field.name)
      : { ...args, [field.name]: lines }
  }
  if (text === "" && !field.required && field.kind !== "multiline")
    return without(args, field.name)
  return { ...args, [field.name]: text }
}

export type ParsedJson<T> =
  { ok: true; value: T } | { ok: false; error: "invalid" | "not_object" }

export function parseJsonValue(text: string): ParsedJson<unknown> {
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false, error: "invalid" }
  }
}

/** The JSON editor's text → arguments (must be an object; empty text means `{}`). */
export function parseArgsText(text: string): ParsedJson<Args> {
  if (!text.trim()) return { ok: true, value: {} }
  const parsed = parseJsonValue(text)
  if (!parsed.ok) return parsed
  const value = parsed.value
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return { ok: false, error: "not_object" }
  return { ok: true, value: value as Args }
}

export function formatArgs(args: Args): string {
  return JSON.stringify(args, null, 2)
}

/** A schema default as shown in a hint (`""` for the empty string). */
export function formatDefault(value: unknown): string {
  return typeof value === "string" ? JSON.stringify(value) : String(value)
}

/** Base64 of a file's bytes, in chunks (no giant intermediate strings). */
export async function fileToBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ""
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary)
}
