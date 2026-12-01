# Davflare agent layouts (v2)

Repo-only demos (not the R2 tree): [`skills/davflare/`](../skills/davflare/) — **official Agent Skill** (`npx skills add jamcaaxian/davflare --skill davflare`); [`agents/examples/davflare-skill/`](../agents/examples/davflare-skill/) — install notes; [`agents/examples/hello-site/`](../agents/examples/hello-site/) — reproducible `publish_site` / `image_upload` playbook; [`agents/examples/obsidian-sync/`](../agents/examples/obsidian-sync/) — Obsidian (Remotely Save) sync setup and WebDAV self-check; [`agents/examples/mcp-export/`](../agents/examples/mcp-export/) — Cursor / Claude Desktop MCP client configs (env placeholders only); [`agents/examples/backup-cron/`](../agents/examples/backup-cron/) — crontab + GitHub Actions for `davflare sync` (secrets `DAVFLARE_SERVER` / `DAVFLARE_KEY`, no live keys in files).

Store Cursor (and later Codex / Claude / OpenCode) **skills**, **rules**, and **MCP** snippets on R2 using a fixed directory tree. v2 adds MCP `pull` / `push` that walk this tree (the web UI still works). No file watcher. Secrets are not stored as files.

Merge order when the same name exists at more than one layer: **project > agent > global**.

## Remote tree

```
agents/
  global/
    skills/{name}/SKILL.md
    rules/
    mcp/
  {agent}/                 # cursor | claude | codex | opencode
    skills/{name}/SKILL.md
    rules/
    mcp/
    {project}/             # repo or workspace name, e.g. Davflare
      skills/{name}/SKILL.md
      rules/
      mcp/
```

Slugs are lowercase (`cursor`, not `Cursor`). Project names match the repo/workspace name.

| Type | What lives in that folder |
| --- | --- |
| `skills/{name}/SKILL.md` | One directory per skill (optional helpers beside SKILL.md) |
| `rules/` | Cursor `.mdc` rule files (or `AGENTS.md`) |
| `mcp/` | `mcp.json` only — **placeholders, never raw keys** |

Example keys:

- `agents/global/skills/commit/SKILL.md`
- `agents/cursor/rules/typescript.mdc`
- `agents/cursor/mcp/mcp.json`
- `agents/cursor/Davflare/skills/pages-deploy/SKILL.md`
- `agents/cursor/Davflare/mcp/mcp.json`

## Cursor local paths

| Layer | skills | rules | mcp |
| --- | --- | --- | --- |
| global / agent | `~/.cursor/skills/<name>/SKILL.md` | copy `.mdc` into `~/.cursor/rules/` (or apply as User Rules) | `~/.cursor/mcp.json` |
| project | `<repo>/.cursor/skills/<name>/SKILL.md` | `<repo>/.cursor/rules/*.mdc` | `<repo>/.cursor/mcp.json` |

Cursor MCP also accepts `${env:NAME}` in `headers` / `url`. Use that. Do not upload a file that contains `Bearer fd_…` or a pasted token.

Safe remote `mcp.json` (store this, not a live key):

```json
{
  "mcpServers": {
    "davflare": {
      "url": "https://<your-domain.com>/mcp",
      "headers": {
        "Authorization": "Bearer ${env:DAVFLARE_API_KEY}"
      }
    }
  }
}
```

## pull / push (v2)

`GET /api/list` and the MCP `list` tool are still **depth 1**. Use `pull` / `push` instead of walking by hand.

`pull` args: `agent` (optional, e.g. `cursor`), `project` (optional; requires `agent`), `type` optional filter (`skills` | `rules` | `mcp`). It walks `agents/{global|agent|agent/project}/{skills|rules|mcp}/` and returns the tree plus file contents. Each file is tagged with `layer`, `rel`, and the remote `key`. Merge order for the client: **project > agent > global**. Files larger than 1 MiB carry only their first page (`part`, `totalParts`, plus a `note`); read the rest with `download` and `part=N`. A single `pull` inlines at most **8 MiB** of content in total: files that no longer fit are listed with a `note` and no content, so read them with `download`.

`push` args: the same `agent` / `project` plus `files: [{ path, content, encoding? }]`. Paths are relative to that layer root (omit both → `agents/global/`). Parents are created as needed. `mcp.json` must use `${env:...}` placeholders — raw API keys (`fd_…`, `Bearer` tokens that are not `${env:…}`) are rejected. `push` validates **every** file first (path, content, `mcp.json` placeholders, 25 MB total across the call) and writes only if all of them pass, so a bad entry never leaves a half-written push. No local disk watcher; the agent calls the tool with file contents.

Access tokens apply as everywhere: a read-only token cannot `push`, and a token with a `root` only sees and writes the part of the tree inside it.

The depth-1 `list` + `download` / `upload` recipe still works if you need it. MCP uploads over 1 MiB are chunked automatically (cap 25 MB); bigger files go through the web UI or davflare-cli.

v3 may add other agents and conflict policy. Do not auto-sync and do not watch the local disk.



## Official skill

Installable playbook so Cursor / Claude / Codex use `/mcp` (25 tools) and the Open API.

```bash
npx skills add jamcaaxian/davflare --skill davflare
npx skills add jamcaaxian/davflare --skill davflare -g -a cursor
```

Or copy [`skills/davflare/SKILL.md`](../skills/davflare/SKILL.md) to `~/.cursor/skills/davflare/SKILL.md`. On a live drive, Settings → Integrations → **Agent skill** copies/downloads the same text (with your origin filled in).

That card is **not** the MCP config export: use **AI assistants** to wire the client; use **Agent skill** to teach the agent what to do afterward. Details: [`agents/examples/davflare-skill/`](../agents/examples/davflare-skill/).

## 2 minutes: connect Davflare to an AI assistant

Use the same-origin `POST /mcp` and an access token. Prefer Settings → Integrations → **AI assistants** (copy or download). Tokens stay in environment variables, never in the downloaded file.

1. Open Settings → Features and leave **API Key** and **MCP** on. Then open Settings → **Access tokens** → *New token* → *AI assistant* and create a token (shown once; optionally read-only or limited to a folder).
2. On the Settings → Integrations → **AI assistants** card:
   - **Cursor:** copy/download `mcp.json` → save as `~/.cursor/mcp.json` or `<repo>/.cursor/mcp.json`.
   - **Claude Code:** copy the `claude mcp add-json` command and run it once in a terminal.
   - **Claude Desktop:** copy/download `claude_desktop_config.json` and merge the `davflare` entry into your Claude config (macOS `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows `%APPDATA%\Claude\claude_desktop_config.json`). Claude Desktop is stdio-only, so the export bridges remote `/mcp` with [`mcp-remote`](https://www.npmjs.com/package/mcp-remote).
3. Set `DAVFLARE_API_KEY` to your token (`export DAVFLARE_API_KEY=fd_…` before launching the client). Cursor reads `${env:DAVFLARE_API_KEY}` from `mcp.json`; Claude Desktop / `mcp-remote` expands `${DAVFLARE_API_KEY}` in the header arg.
4. Fully restart the client. Ask it to list Davflare tools (`tools/list`) or open [`agents/examples/hello-site/`](../agents/examples/hello-site/).

Static samples: [`agents/examples/mcp-export/`](../agents/examples/mcp-export/). The in-browser playground at `/playground` (signed in, it uses your session; or paste a token) is handy to smoke-test a token before you wire a client.

## Web UI

The file browser can create and edit the same `agents/…` tree. That is the supported way to manage these files without an MCP client.
