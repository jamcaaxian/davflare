/**
 * Client configuration builders for Settings → Integrations (ported from legacy/src/app/{mcpExport,
 * imageHostExport,backupCron,mobileUpload,agentsSkill}.ts). Pure functions; every export uses a
 * placeholder (`${env:DAVFLARE_API_KEY}` or `YOUR_API_KEY`) and never embeds a live key.
 */

export const MCP_API_KEY_ENV = "DAVFLARE_API_KEY"
export const API_KEY_PLACEHOLDER = "YOUR_API_KEY"
export const DRIVE_ORIGIN_PLACEHOLDER = "https://<drive-origin>"

export function normalizeOrigin(origin: string): string {
  const raw = origin.trim()
  if (!raw) return ""
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`)
    return url.protocol === "http:" || url.protocol === "https:"
      ? `${url.protocol}//${url.host}`
      : ""
  } catch {
    return ""
  }
}

export const mcpEndpoint = (origin: string) =>
  `${normalizeOrigin(origin) || origin.replace(/\/+$/, "")}/mcp`
export const webdavEndpoint = (origin: string) =>
  `${normalizeOrigin(origin)}/webdav/`
export const imagesEndpoint = (origin: string) =>
  `${normalizeOrigin(origin)}/api/images`

/** Normalise a folder for `?path=`: no leading slash, trailing slash, never the internal tree. */
export function uploadFolder(path: string): string {
  let folder = path.trim().replace(/^\/+/, "")
  if (
    !folder ||
    folder === "_$flaredrive$" ||
    folder.startsWith("_$flaredrive$/")
  )
    return ""
  if (!folder.endsWith("/")) folder += "/"
  return folder
}

export function uploadEndpoint(origin: string, folder: string): string {
  const normalized = uploadFolder(folder)
  return `${normalizeOrigin(origin)}/api/upload${normalized ? `?path=${encodeURIComponent(normalized)}` : ""}`
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

/** True when exported text contains something that looks like a live key. */
export function containsRawKey(text: string): boolean {
  if (/\bfd_[A-Za-z0-9_-]{8,}\b/.test(text)) return true
  return /Bearer\s+(?!YOUR_API_KEY)(?!\$\{)[A-Za-z0-9._-]{12,}/i.test(text)
}

/* -------------------------------------------------------------------------------------------- */
/* MCP clients                                                                                  */

export function cursorMcpJson(origin: string): string {
  return json({
    mcpServers: {
      davflare: {
        url: mcpEndpoint(origin),
        headers: { Authorization: `Bearer \${env:${MCP_API_KEY_ENV}}` },
      },
    },
  })
}

/** Claude Desktop is stdio-only: bridge the remote endpoint with mcp-remote. */
export function claudeDesktopMcpJson(origin: string): string {
  return json({
    mcpServers: {
      davflare: {
        command: "npx",
        args: [
          "-y",
          "mcp-remote",
          mcpEndpoint(origin),
          "--header",
          `Authorization:Bearer \${${MCP_API_KEY_ENV}}`,
        ],
      },
    },
  })
}

/** Claude Code: `add-json` keeps `${VAR}` literal (single quotes), it is expanded when Claude starts. */
export function claudeCodeMcpCommand(origin: string): string {
  const config = {
    type: "http",
    url: mcpEndpoint(origin),
    headers: { Authorization: `Bearer \${${MCP_API_KEY_ENV}}` },
  }
  return `claude mcp add-json davflare '${JSON.stringify(config)}'\n`
}

/* -------------------------------------------------------------------------------------------- */
/* Image host clients                                                                           */

export function sharexSxcu(origin: string): string {
  return json({
    Version: "15.0.0",
    Name: "Davflare",
    DestinationType: "ImageUploader",
    RequestMethod: "POST",
    RequestURL: imagesEndpoint(origin),
    Headers: {
      Authorization: `Bearer ${API_KEY_PLACEHOLDER}`,
      "X-File-Name": "{filename}",
    },
    Body: "Binary",
    URL: "{json:url}",
    ErrorMessage: "{response}",
  })
}

/** What to type into uPic's "Custom" host form (Preferences → Image hosts → + → Custom). */
export function upicValues(origin: string): string {
  return [
    `API URL: ${imagesEndpoint(origin)}`,
    "Request method: POST",
    "File field name: file",
    `Header  Authorization: Bearer ${API_KEY_PLACEHOLDER}`,
    "Result URL path: url",
  ].join("\n")
}

/** What PicGo / PicList asks for once picgo-plugin-davflare is installed. */
export function picgoValues(origin: string): string {
  return [
    `Site URL: ${normalizeOrigin(origin)}`,
    `API Key: ${API_KEY_PLACEHOLDER}`,
  ].join("\n")
}

/** Typora "Custom Command": `$1` is the local file; stdout must be the public URL. */
export function typoraCommand(origin: string): string {
  return [
    `curl -sS -X POST '${imagesEndpoint(origin)}'`,
    `-H 'Authorization: Bearer ${API_KEY_PLACEHOLDER}'`,
    `-H "X-File-Name: $(basename "$1")"`,
    `--data-binary @"$1"`,
    `| sed -n 's/.*"url"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p'`,
  ].join(" ")
}

/* -------------------------------------------------------------------------------------------- */
/* Scheduled backup (davflare-cli)                                                              */

export function backupCrontab(origin: string): string {
  const server = normalizeOrigin(origin) || "https://drive.example.com"
  return [
    "# Davflare scheduled backup with davflare-cli",
    `# 1) npm i -g davflare-cli && davflare login --server ${server}`,
    "#    (stores a token in ~/.config/davflare/config.json, mode 0600 — no key in crontab)",
    "# 2) Or keep secrets in ~/.config/davflare/env (chmod 600):",
    `#      export DAVFLARE_SERVER=${server}`,
    "#      export DAVFLARE_KEY=<API_KEY>",
    "# 3) crontab -e and paste a line below (adjust the paths).",
    "#",
    "# push ~/Documents to the drive every day at 03:00",
    "0 3 * * * davflare sync push ~/Documents backups/daily >>~/logs/davflare-sync.log 2>&1",
    "# pull the drive folder back at 03:30",
    "30 3 * * * davflare sync pull ~/Documents backups/daily >>~/logs/davflare-pull.log 2>&1",
    "# variant reading ~/.config/davflare/env",
    '0 3 * * * . "$HOME/.config/davflare/env" && davflare sync push ~/Documents backups/daily',
    "",
  ].join("\n")
}

/* -------------------------------------------------------------------------------------------- */
/* Phone uploads                                                                                */

export type MobileMode = "upload" | "images"

export function mobileEndpoint(
  origin: string,
  folder: string,
  mode: MobileMode
): string {
  return mode === "images"
    ? imagesEndpoint(origin)
    : uploadEndpoint(origin, folder)
}

export function mobileCurl(
  origin: string,
  folder: string,
  mode: MobileMode
): string {
  return [
    `curl -sS -X POST '${mobileEndpoint(origin, folder, mode)}'`,
    `-H 'Authorization: Bearer ${API_KEY_PLACEHOLDER}'`,
    `-H "X-File-Name: $(basename "$1")"`,
    `--data-binary @"$1"`,
  ].join(" ")
}

/** Values to type into iOS Shortcuts' "Get Contents of URL" action. */
export function mobileValues(
  origin: string,
  folder: string,
  mode: MobileMode
): string {
  return [
    `URL: ${mobileEndpoint(origin, folder, mode)}`,
    "Method: POST",
    `Header Authorization: Bearer ${API_KEY_PLACEHOLDER}`,
    "Header X-File-Name: <file name>",
    "Request Body: File",
  ].join("\n")
}

/** A recipe for Android HTTP Shortcuts (recreate it, or use "Import from cURL"). */
export function androidRecipe(
  origin: string,
  folder: string,
  mode: MobileMode
): string {
  return json({
    name: mode === "images" ? "Davflare image host" : "Davflare upload",
    client: "HTTP Shortcuts",
    method: "POST",
    url: mobileEndpoint(origin, folder, mode),
    headers: {
      Authorization: `Bearer ${API_KEY_PLACEHOLDER}`,
      "X-File-Name": "{{file.name}}",
    },
    body: "file (from the share sheet)",
    notes: [
      `Replace ${API_KEY_PLACEHOLDER} with an access token from Settings → Access tokens.`,
      mode === "images"
        ? "The JSON response has `url`: the public link on SITES_HOST."
        : `Files land in ${uploadFolder(folder) || "the drive root"}; same names get a "(2)" suffix.`,
    ],
  })
}

/* -------------------------------------------------------------------------------------------- */
/* Agent skill                                                                                  */

export function davflareSkillMarkdown(
  driveOrigin: string = DRIVE_ORIGIN_PLACEHOLDER
): string {
  const origin =
    driveOrigin.trim().replace(/\/+$/, "") || DRIVE_ORIGIN_PLACEHOLDER
  const mcpUrl = `${origin}/mcp`
  const envRef = `\${env:${MCP_API_KEY_ENV}}`
  return `---
name: davflare
description: Use Davflare (a self-hosted drive on Cloudflare Workers + R2) via same-origin MCP /mcp (~25 tools) and the Open API — upload/download, shares, trash, publish_site to sites/{slug}/, image host. Use when the user mentions Davflare, FlareDrive, an R2 drive over MCP, static sites on SITES_HOST, or connecting Cursor/Claude to a personal drive.
---

# Davflare

Davflare is a self-hosted drive on **Cloudflare Workers + R2**. One deployment serves:

- Web app (files, photos, settings, sites, image host)
- WebDAV at \`/webdav\`
- Streamable HTTP MCP at \`POST /mcp\` (~25 tools)
- Open API under \`/api/*\` (same tokens as MCP)

**Do not invent APIs or MCP tools.** Only call what already exists on this drive.

## Auth

1. Open \`${origin}/settings/features\` and leave **API access** and **MCP** on.
2. Create an access token with the MCP permission at \`${origin}/settings/access\` (\`fd_…\`, shown once).
3. Clients send \`Authorization: Bearer <token>\` or \`X-Api-Key: <token>\`.
4. In Cursor \`mcp.json\`, skill files and R2 \`agents/**/mcp/mcp.json\`, use **only** \`${envRef}\` — never a raw \`fd_…\` key.
5. Set the variable before the client starts: \`export ${MCP_API_KEY_ENV}=fd_…\`.

MCP depends on API access: if it is off, \`/mcp\` answers **404** even when MCP is on.

## Connect MCP (Cursor)

Endpoint: \`${mcpUrl}\`

\`\`\`json
{
  "mcpServers": {
    "davflare": {
      "url": "${mcpUrl}",
      "headers": {
        "Authorization": "Bearer ${envRef}"
      }
    }
  }
}
\`\`\`

Save as \`~/.cursor/mcp.json\` or \`<repo>/.cursor/mcp.json\`, restart Cursor, then ask for \`tools/list\`.

Settings → **Integrations → AI assistants** exports the same configs (env placeholders); Claude Desktop is stdio-only, so that export bridges \`/mcp\` with \`mcp-remote\`. This skill teaches **how to use** Davflare once MCP is connected.

## Core MCP tools (~25)

File ops: \`list\`, \`upload\`, \`download\`, \`mkdir\`, \`delete\`, \`search\`, \`move\`, \`copy\`, \`stat\`, \`zip\`

Shares: \`share_create\`, \`share_list\`, \`share_revoke\`

Trash: \`trash_list\`, \`trash_restore\`, \`trash_empty\` (\`delete\` soft-deletes by default; \`hard=true\` is permanent)

Sites: \`sites_list\`, \`sites_config\`, \`sites_delete\`, \`publish_site\`

Agents tree: \`pull\`, \`push\`

Image host: \`image_upload\`, \`image_list\`, \`image_delete\` → public \`https://<SITES_HOST>/i/{id}\`

Uploads over 1 MiB auto-chunk (cap 25 MB). Larger files: the web app or \`davflare-cli\`.

The Open API mirrors these under \`/api/*\` (see \`docs/API.md\`). Prefer MCP tools once connected.

## Agents R2 tree

Remote layout (merge **project > agent > global**):

\`\`\`
agents/
  global/{skills|rules|mcp}/
  {agent}/                # cursor | claude | codex | opencode
    {skills|rules|mcp}/
    {project}/
      {skills|rules|mcp}/
\`\`\`

- \`pull\` / \`push\` walk this tree (a depth-1 \`list\` is not enough).
- \`mcp.json\` under \`agents/**/mcp/\` must use \`${envRef}\` placeholders — raw keys are rejected.
- Details: \`docs/agents.md\`.

## Common playbooks

### Publish a folder as a static site

1. Turn **Static sites** on and set the Worker variable \`SITES_HOST\` to a **hostname only** (e.g. \`sites.example.com\`) bound to the same Worker.
2. Upload content into a drive folder (e.g. \`examples/hello-site/\`).
3. Call \`publish_site\` with \`slug\` + \`source\` (the drive folder).
4. Open \`https://<SITES_HOST>/{slug}/\`.

Reproducible demo: \`agents/examples/hello-site/SKILL.md\`.

### Image host (Markdown links)

1. Turn **Image host** on and set \`SITES_HOST\`.
2. \`image_upload\` (base64 / file) → use the returned URL / Markdown.
3. Public form: \`https://<SITES_HOST>/i/{id}\`.

### Share a file or folder

\`share_create\` with a path and optional \`expiresInHours\` / \`extractCode\` → share URL. Manage with \`share_list\` / \`share_revoke\`.

### Store agent skills on R2

\`push\` files into \`agents/cursor/<project>/skills/<name>/SKILL.md\` (or the global/agent layers), then \`pull\` on another machine. There is no local disk watcher.

## In-repo examples (prefer these over inventing steps)

| Example | Purpose |
| --- | --- |
| \`agents/examples/hello-site/\` | \`publish_site\` / optional \`image_upload\` |
| \`agents/examples/mcp-export/\` | Cursor / Claude Desktop MCP configs |
| \`agents/examples/mobile-upload/\` | Phone → \`POST /api/upload\` or \`/api/images\` |
| \`agents/examples/image-host-export/\` | ShareX / Typora |
| \`agents/examples/backup-cron/\` | \`davflare sync\` crontab + Actions |
| \`agents/examples/davflare-skill/\` | How to install **this** skill |

## Install this skill

Copy \`skills/davflare/SKILL.md\` to \`~/.cursor/skills/davflare/SKILL.md\` or \`<repo>/.agents/skills/davflare/SKILL.md\`.

From a live drive: Settings → **Integrations → Agent skill** → Copy / Download \`SKILL.md\` (with your origin filled in).

## Do not

- Do not invent MCP tool names or Open API routes.
- Do not store raw \`fd_…\` keys in files, git, or R2 \`agents/**/mcp/\`.
- Do not treat \`SITES_HOST\` as a full URL — hostname only.
- Do not rename the R2 binding (\`BUCKET\`) or the bucket it points at.

## Done when

\`tools/list\` returns the Davflare catalog, and a smoke action works (e.g. \`list\` on the root, or \`publish_site\` for hello-site).
`
}
