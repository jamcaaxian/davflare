---
name: davflare
description: Use Davflare (a self-hosted drive on Cloudflare Workers + R2) via same-origin MCP /mcp (~25 tools) and the Open API — upload/download, shares, trash, publish_site to sites/{slug}/, image host. Use when the user mentions Davflare, FlareDrive, an R2 drive over MCP, static sites on SITES_HOST, or connecting Cursor/Claude to a personal drive.
---

# Davflare

Davflare is a self-hosted drive on **Cloudflare Workers + R2**. One deployment serves:

- Web app (files, photos, settings, sites, image host)
- WebDAV at `/webdav`
- Streamable HTTP MCP at `POST /mcp` (~25 tools)
- Open API under `/api/*` (same tokens as MCP)

**Do not invent APIs or MCP tools.** Only call what already exists on this drive.

## Auth

1. Open `https://<drive-origin>/settings/features` and leave **API access** and **MCP** on.
2. Create an access token with the MCP permission at `https://<drive-origin>/settings/access` (`fd_…`, shown once).
3. Clients send `Authorization: Bearer <token>` or `X-Api-Key: <token>`.
4. In Cursor `mcp.json`, skill files and R2 `agents/**/mcp/mcp.json`, use **only** `${env:DAVFLARE_API_KEY}` — never a raw `fd_…` key.
5. Set the variable before the client starts: `export DAVFLARE_API_KEY=fd_…`.

MCP depends on API access: if it is off, `/mcp` answers **404** even when MCP is on.

## Connect MCP (Cursor)

Endpoint: `https://<drive-origin>/mcp`

```json
{
  "mcpServers": {
    "davflare": {
      "url": "https://<drive-origin>/mcp",
      "headers": {
        "Authorization": "Bearer ${env:DAVFLARE_API_KEY}"
      }
    }
  }
}
```

Save as `~/.cursor/mcp.json` or `<repo>/.cursor/mcp.json`, restart Cursor, then ask for `tools/list`.

Settings → **Integrations → AI assistants** exports the same configs (env placeholders); Claude Desktop is stdio-only, so that export bridges `/mcp` with `mcp-remote`. This skill teaches **how to use** Davflare once MCP is connected.

## Core MCP tools (~25)

File ops: `list`, `upload`, `download`, `mkdir`, `delete`, `search`, `move`, `copy`, `stat`, `zip`

Shares: `share_create`, `share_list`, `share_revoke`

Trash: `trash_list`, `trash_restore`, `trash_empty` (`delete` soft-deletes by default; `hard=true` is permanent)

Sites: `sites_list`, `sites_config`, `sites_delete`, `publish_site`

Agents tree: `pull`, `push`

Image host: `image_upload`, `image_list`, `image_delete` → public `https://<SITES_HOST>/i/{id}`

Uploads over 1 MiB auto-chunk (cap 25 MB). Larger files: the web app or `davflare-cli`.

The Open API mirrors these under `/api/*` (see `docs/API.md`). Prefer MCP tools once connected.

## Agents R2 tree

Remote layout (merge **project > agent > global**):

```
agents/
  global/{skills|rules|mcp}/
  {agent}/                # cursor | claude | codex | opencode
    {skills|rules|mcp}/
    {project}/
      {skills|rules|mcp}/
```

- `pull` / `push` walk this tree (a depth-1 `list` is not enough).
- `mcp.json` under `agents/**/mcp/` must use `${env:DAVFLARE_API_KEY}` placeholders — raw keys are rejected.
- Details: `docs/agents.md`.

## Common playbooks

### Publish a folder as a static site

1. Turn **Static sites** on and set the Worker variable `SITES_HOST` to a **hostname only** (e.g. `sites.example.com`) bound to the same Worker.
2. Upload content into a drive folder (e.g. `examples/hello-site/`).
3. Call `publish_site` with `slug` + `source` (the drive folder).
4. Open `https://<SITES_HOST>/{slug}/`.

Reproducible demo: `agents/examples/hello-site/SKILL.md`.

### Image host (Markdown links)

1. Turn **Image host** on and set `SITES_HOST`.
2. `image_upload` (base64 / file) → use the returned URL / Markdown.
3. Public form: `https://<SITES_HOST>/i/{id}`.

### Share a file or folder

`share_create` with a path and optional `expiresInHours` / `extractCode` → share URL. Manage with `share_list` / `share_revoke`.

### Store agent skills on R2

`push` files into `agents/cursor/<project>/skills/<name>/SKILL.md` (or the global/agent layers), then `pull` on another machine. There is no local disk watcher.

## In-repo examples (prefer these over inventing steps)

| Example | Purpose |
| --- | --- |
| `agents/examples/hello-site/` | `publish_site` / optional `image_upload` |
| `agents/examples/mcp-export/` | Cursor / Claude Desktop MCP configs |
| `agents/examples/mobile-upload/` | Phone → `POST /api/upload` or `/api/images` |
| `agents/examples/image-host-export/` | ShareX / Typora |
| `agents/examples/backup-cron/` | `davflare sync` crontab + Actions |
| `agents/examples/davflare-skill/` | How to install **this** skill |

## Install this skill

Copy `skills/davflare/SKILL.md` to `~/.cursor/skills/davflare/SKILL.md` or `<repo>/.agents/skills/davflare/SKILL.md`.

From a live drive: Settings → **Integrations → Agent skill** → Copy / Download `SKILL.md` (with your origin filled in).

## Do not

- Do not invent MCP tool names or Open API routes.
- Do not store raw `fd_…` keys in files, git, or R2 `agents/**/mcp/`.
- Do not treat `SITES_HOST` as a full URL — hostname only.
- Do not rename the R2 binding (`BUCKET`) or the bucket it points at.

## Done when

`tools/list` returns the Davflare catalog, and a smoke action works (e.g. `list` on the root, or `publish_site` for hello-site).
