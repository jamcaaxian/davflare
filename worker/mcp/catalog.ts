/**
 * The tool catalog for `tools/list`. Names, descriptions, argument schemas and defaults are the
 * legacy ones (legacy/functions/_mcpTools.ts); v2 adds `title` and `annotations`.
 *
 * Annotation defaults in the spec are readOnly false, destructive true, idempotent false, openWorld
 * true, so every tool states all four. `openWorldHint` marks tools that make content public
 * (share links, sites, the image host).
 */
import type { McpTool, McpToolAnnotations } from "@shared/api/mcp"

const read: McpToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
}

function write(hints: Partial<McpToolAnnotations>): McpToolAnnotations {
  return {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
    ...hints,
  }
}

const partArgs = (what: string) => ({
  part: {
    type: "number" as const,
    minimum: 1,
    description: `1-based part index for paged download of large ${what}`,
  },
  partSize: {
    type: "number" as const,
    minimum: 1,
    maximum: 1048576,
    description: `Chunk size in bytes for paged ${what === "files" ? "download" : "zip download"}; default 1 MiB`,
  },
})

const encodingArg = (fallback: "utf8" | "base64", description: string) => ({
  type: "string" as const,
  enum: ["utf8", "base64"] as const,
  default: fallback,
  description,
})

export const MCP_TOOLS: readonly McpTool[] = [
  {
    name: "list",
    title: "List folder",
    description:
      "List files and folders at path (depth 1). Empty path is the root.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          default: "",
          description: "Folder key; empty string is the root",
        },
        limit: {
          type: "number",
          minimum: 1,
          maximum: 1000,
          description: "Page size 1-1000",
        },
        cursor: {
          type: "string",
          description: "Pagination cursor from the previous nextCursor",
        },
      },
    },
    annotations: read,
  },
  {
    name: "upload",
    title: "Upload file",
    description:
      "Upload a file. Up to 1 MiB is sent inline; larger content (up to 25 MB) is automatically uploaded in multipart chunks. For even larger files use the web UI or API key scripts.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          default: "",
          description: "Target folder; empty is the root",
        },
        name: { type: "string", description: "File name" },
        content: {
          type: "string",
          description: "File content (utf8 text or base64)",
        },
        encoding: encodingArg("utf8", "How to decode content; default utf8"),
        overwrite: {
          type: "boolean",
          description:
            "Overwrite if the same name already exists (inline uploads only)",
        },
      },
      required: ["name", "content"],
    },
    annotations: write({ destructiveHint: true }),
  },
  {
    name: "download",
    title: "Download file",
    description:
      "Download a file. Up to 1 MiB is returned inline (utf8 text or base64). For larger files pass part (1-based) to page through the file in partSize (default 1 MiB) chunks as base64.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Object key of the file" },
        ...partArgs("files"),
      },
      required: ["path"],
    },
    annotations: read,
  },
  {
    name: "zip",
    title: "Zip folder",
    description:
      "Zip a folder (or single file) and return the archive. Up to 1 MiB is returned inline as base64. Larger zips: pass part (1-based) to page through the buffered archive in partSize (default 1 MiB) chunks. Cap 25 MB; beyond that use GET /api/archive with an API key (no public share link).",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description:
            "Folder or file key to zip (directories strip the folder prefix)",
        },
        ...partArgs("zips"),
      },
      required: ["path"],
    },
    annotations: read,
  },
  {
    name: "mkdir",
    title: "Create folder",
    description: "Create a folder (parent folders are created automatically).",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Folder key to create" },
      },
      required: ["path"],
    },
    annotations: write({ idempotentHint: true }),
  },
  {
    name: "delete",
    title: "Delete",
    description:
      "Delete a file or folder. Default is soft delete to trash; set hard=true to permanently delete.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "File or folder key" },
        hard: {
          type: "boolean",
          default: false,
          description:
            "If true, permanently delete; otherwise soft-delete to trash",
        },
      },
      required: ["path"],
    },
    annotations: write({ destructiveHint: true, idempotentHint: true }),
  },
  {
    name: "search",
    title: "Search files",
    description:
      "Search all objects by filename substring (server-side full scan). Returns matches with a nextCursor for pagination.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Filename substring to match" },
        limit: {
          type: "number",
          minimum: 1,
          maximum: 500,
          description: "Max matches per page (default 100)",
        },
        cursor: {
          type: "string",
          description: "Pagination cursor from the previous nextCursor",
        },
      },
      required: ["query"],
    },
    annotations: read,
  },
  {
    name: "move",
    title: "Move or rename",
    description: "Move/rename a file or folder to a new key.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Source file or folder key" },
        to: { type: "string", description: "Destination key" },
        overwrite: {
          type: "boolean",
          default: false,
          description: "Overwrite destination file if it exists",
        },
      },
      required: ["from", "to"],
    },
    annotations: write({ destructiveHint: true }),
  },
  {
    name: "copy",
    title: "Copy file",
    description:
      "Copy a file to a new key (metadata preserved). Directories are not supported — copy files individually.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Source file key" },
        to: { type: "string", description: "Destination file key" },
        overwrite: {
          type: "boolean",
          default: false,
          description: "Overwrite destination file if it exists",
        },
      },
      required: ["from", "to"],
    },
    annotations: write({ destructiveHint: true, idempotentHint: true }),
  },
  {
    name: "stat",
    title: "File info",
    description:
      "Get object metadata: kind (file/directory), size, etag, uploaded time, content type.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "File or folder key" },
      },
      required: ["path"],
    },
    annotations: read,
  },
  {
    name: "share_create",
    title: "Create share link",
    description:
      "Create a public share link for a file or folder. Returns JSON including a forwardable `url` and `token`. The plain `url` opens a landing page with a download button (files and folders alike); append `?download=1` for a direct download (folders download as a zip). Optional extract code (4-32 chars) and expiry in hours.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "File or folder key to share" },
        extractCode: {
          type: "string",
          description: "Optional extraction code, 4-32 characters",
        },
        expiresInHours: {
          type: "number",
          minimum: 1,
          description: "Optional expiry in hours from now",
        },
      },
      required: ["path"],
    },
    annotations: write({ openWorldHint: true }),
  },
  {
    name: "share_list",
    title: "List share links",
    description:
      "List all active share links (token, target, expiry, extract code).",
    inputSchema: { type: "object", properties: {} },
    annotations: read,
  },
  {
    name: "share_revoke",
    title: "Revoke share link",
    description: "Revoke a share link by token.",
    inputSchema: {
      type: "object",
      properties: {
        token: {
          type: "string",
          description: "Share token from share_create/share_list",
        },
      },
      required: ["token"],
    },
    annotations: write({ destructiveHint: true, idempotentHint: true }),
  },
  {
    name: "trash_list",
    title: "List trash",
    description:
      "List soft-deleted items in trash (trashKey, originalKey, name, deletedAt, size).",
    inputSchema: { type: "object", properties: {} },
    annotations: read,
  },
  {
    name: "trash_restore",
    title: "Restore from trash",
    description:
      "Restore soft-deleted item(s) from trash by trashKey (from trash_list). Fails with conflict if the original path already exists.",
    inputSchema: {
      type: "object",
      properties: {
        trashKey: {
          type: "string",
          description: "Single trash id from trash_list",
        },
        trashKeys: {
          type: "array",
          items: { type: "string" },
          description: "One or more trash ids from trash_list",
        },
      },
    },
    annotations: write({ idempotentHint: true }),
  },
  {
    name: "trash_empty",
    title: "Empty trash",
    description:
      "Permanently delete trash entries. With no args, empties the entire trash. Pass trashKeys to delete specific entries only.",
    inputSchema: {
      type: "object",
      properties: {
        trashKeys: {
          type: "array",
          items: { type: "string" },
          description: "Optional trash ids; omit to empty all",
        },
      },
    },
    annotations: write({ destructiveHint: true, idempotentHint: true }),
  },
  {
    name: "sites_list",
    title: "List sites",
    description:
      "List static sites hosted under sites/ with their SPA flag and cached stats (file count, total size).",
    inputSchema: {
      type: "object",
      properties: {
        stats: {
          type: "boolean",
          default: true,
          description:
            "Include per-site stats (may be cached up to 10 minutes)",
        },
      },
    },
    annotations: read,
  },
  {
    name: "sites_config",
    title: "Configure site",
    description:
      "Update a site config. spa=true makes unknown paths fall back to the site index.html (SPA history routing). The site must already exist.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Site slug" },
        spa: { type: "boolean", description: "Enable SPA index.html fallback" },
      },
      required: ["slug", "spa"],
    },
    annotations: write({ idempotentHint: true }),
  },
  {
    name: "sites_delete",
    title: "Delete site",
    description:
      "Delete a static site. Default removes files but keeps the config (SPA flag survives redeploys); purge=true also removes the config.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Site slug" },
        purge: {
          type: "boolean",
          default: false,
          description: "Also delete the site config",
        },
      },
      required: ["slug"],
    },
    annotations: write({ destructiveHint: true, idempotentHint: true }),
  },
  {
    name: "pull",
    title: "Pull agent files",
    description:
      "Walk agents/{global|agent|agent/project}/{skills|rules|mcp}/ and return the tree plus file contents. Merge order for the client: project > agent > global (files are tagged with layer and remote key). Large files page with part/partSize like download.",
    inputSchema: {
      type: "object",
      properties: {
        agent: {
          type: "string",
          description:
            "Optional agent slug, e.g. cursor. Omit to read the global layer only.",
        },
        project: {
          type: "string",
          description:
            "Optional project/workspace name under that agent. Requires agent.",
        },
        type: {
          type: "string",
          enum: ["skills", "rules", "mcp"],
          description: "Optional folder filter (skills, rules, or mcp)",
        },
      },
    },
    annotations: read,
  },
  {
    name: "push",
    title: "Push agent files",
    description:
      "Upload files into agents/{global|agent|agent/project}/ (mkdir as needed). mcp.json must use ${env:...} placeholders — raw API keys are rejected. No local disk watcher; pass file contents.",
    inputSchema: {
      type: "object",
      properties: {
        agent: {
          type: "string",
          description:
            "Optional agent slug, e.g. cursor. Omit to write the global layer.",
        },
        project: {
          type: "string",
          description: "Optional project/workspace name. Requires agent.",
        },
        files: {
          type: "array",
          description:
            "Files relative to that layer root, e.g. skills/commit/SKILL.md or mcp/mcp.json",
          items: {
            type: "object",
            properties: {
              path: {
                type: "string",
                description: "Relative path under the layer root",
              },
              content: {
                type: "string",
                description: "File content (utf8 text or base64)",
              },
              encoding: encodingArg(
                "utf8",
                "How to decode content; default utf8"
              ),
            },
            required: ["path", "content"],
          },
        },
      },
      required: ["files"],
    },
    annotations: write({ destructiveHint: true, idempotentHint: true }),
  },
  {
    name: "publish_site",
    title: "Publish folder as site",
    description:
      "Copy a drive folder onto sites/{slug}/ (overwrite same names; does not wipe SPA config). Slug is [a-z0-9][a-z0-9-]{0,62}. Errors if the Sites feature switch is off.",
    inputSchema: {
      type: "object",
      properties: {
        slug: {
          type: "string",
          description: "Site slug [a-z0-9][a-z0-9-]{0,62}",
        },
        source: {
          type: "string",
          description: "Source folder key in the drive",
        },
      },
      required: ["slug", "source"],
    },
    annotations: write({
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    }),
  },
  {
    name: "image_upload",
    title: "Upload to image host",
    description:
      "Upload an image to the image host. Returns id, public url (https://<SITES_HOST>/i/{id}) and Markdown ![](...). Use encoding=base64 for binary. Cap 20 MB. Errors if the Image Host switch is off.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "File name including extension, e.g. shot.png",
        },
        content: {
          type: "string",
          description: "Image bytes as utf8 text or base64",
        },
        encoding: encodingArg(
          "base64",
          "How to decode content; default base64 for images"
        ),
        contentType: {
          type: "string",
          description:
            "Optional MIME type, e.g. image/png. Inferred from name if omitted.",
        },
      },
      required: ["name", "content"],
    },
    annotations: write({ openWorldHint: true }),
  },
  {
    name: "image_list",
    title: "List hosted images",
    description:
      "List hosted images with id, name, size, url, and markdown. Errors if the Image Host switch is off.",
    inputSchema: { type: "object", properties: {} },
    annotations: read,
  },
  {
    name: "image_delete",
    title: "Delete hosted image",
    description:
      "Delete a hosted image by id (32 hex chars). Errors if the Image Host switch is off.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "Image id from image_upload / image_list",
        },
      },
      required: ["id"],
    },
    annotations: write({ destructiveHint: true, idempotentHint: true }),
  },
]
