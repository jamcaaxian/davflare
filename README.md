# Davflare

[English](README.md) | [中文](README.zh-CN.md)

[![Deploy to Cloudflare Workers](https://img.shields.io/badge/Deploy%20to-Cloudflare%20Workers-F38020?logo=cloudflare&logoColor=white)](docs/deploy.md) · [Deploy guide](docs/deploy.md)

**Davflare** is a personal cloud drive on **Cloudflare R2**, developed in [jamcaaxian/davflare](https://github.com/jamcaaxian/davflare) (issues and pull requests go there). One Worker serves the web app (React SPA via Workers Static Assets), a WebDAV server, an Open API, an MCP server, share and file-request pages, and a static-site and image host. All metadata lives in your R2 bucket: no database, no KV. [R2 pricing](https://developers.cloudflare.com/r2/platform/pricing/)

> **Workers, not Pages (v2).** Davflare v2 deploys with `npm run deploy` (`wrangler deploy`) and needs the Workers **paid** plan. It reuses an existing bucket and the same variables, so a Pages-era install moves over without migrating any data: see [docs/deploy.md](docs/deploy.md#migrating-from-the-pages-version).

## Screenshots

| | |
| --- | --- |
| ![Files](docs/screenshots/files-light.webp) | ![A folder of photos, dark theme](docs/screenshots/files-dark.webp) |
| ![Photos timeline](docs/screenshots/photos-light.webp) | ![Lightbox with filmstrip](docs/screenshots/lightbox-dark.webp) |
| ![Share a file](docs/screenshots/share-light.webp) | ![Uploads with the transfers card](docs/screenshots/upload-light.webp) |

<p align="center">
  <img src="docs/screenshots/mobile-files-light.webp" alt="Files on a phone" width="260">
  &nbsp;
  <img src="docs/screenshots/mobile-photos-dark.webp" alt="Photos on a phone, dark theme" width="260">
</p>

Screenshots show a generated demo library. `scripts/screenshots.ts` captures the current UI (desktop and phone, light and dark) into `test-results/screens/`.

## Features

- **Files**: grid, list and photo-wall views, folders, search, drag-and-drop, multi-select with marquee, keyboard navigation, ⌘K command palette, chunked uploads with a progress dock, folder and multi-file zip downloads
- **Photos timeline**: every photo and video across the drive on one page, justified rows, date taken from EXIF; thumbnails are built on the server with Cloudflare Images (free quota, falls back to the browser)
- **Lightbox**: zoom and swipe, filmstrip, EXIF panel, video and audio players with Range, PDF, text/code editing, Markdown, HEIC
- **Sharing**: links with expiry or forever, optional extract code, folder zip, QR code; zero-JS preview for media/PDF and a monospace preview with copy for plain text
- **File requests**: write-only upload links that let anyone drop files into one folder
- **Image host**: upload or paste screenshots, public `https://<SITES_HOST>/i/{id}` links, PicGo / ShareX / Typora clients
- **Quick paste**: text to a `.txt` plus a share link: a self-hosted Pastebin
- **Trash**: soft delete with configurable retention (`TRASH_RETENTION_DAYS`), restore, empty
- **Sites**: publish a folder as a static site, album, public directory, docs site, podcast RSS feed, download page, PDF bookshelf or nav page on a separate hostname (`SITES_HOST`); optional password and custom domain; zip deploy; GitHub Action
- **MCP** at `/mcp` (25 tools, protocol versions 2024-11-05 to 2025-11-25) with an in-browser playground at `/playground`, plus the official Agent Skill (`skills/davflare/`)
- **WebDAV** Class 1/2 at `/webdav`, with per-device passwords that can be read-only or limited to a folder
- **Sign-in and tokens**: HttpOnly session, optional passkeys, access tokens with scopes (api / mcp / webdav), read-only mode, folder limit and expiry, same-origin checks and edge rate limits
- **Browser extension** (Chrome MV3): bookmark library on your own WebDAV plus the drive view; see [extension/README.md](extension/README.md)
- `davflare-cli`, agent layouts on R2 (`pull` / `push`), scheduled backup recipes
- Chinese / English UI

## Quick start

Requirements: a Cloudflare account on the Workers **paid** plan with R2 enabled, Node.js 22.12+ and a clone of this repository (`git clone https://github.com/jamcaaxian/davflare.git`).

```bash
npm ci
npx wrangler r2 bucket create <your-bucket>        # skip if you already have one
# edit wrangler.jsonc: r2_buckets[0].bucket_name and routes (your custom domain)
npx wrangler secret put WEBDAV_USERNAME
npx wrangler secret put WEBDAV_PASSWORD
npm run deploy
```

Then open the deployed URL, sign in with that username and password, and visit `/setup` for the health check. Optional variables (`SITES_HOST`, `TRASH_RETENTION_DAYS`, `WEBDAV_PUBLIC_READ`), the Images binding, custom domains and the Pages migration are covered in [docs/deploy.md](docs/deploy.md).

## Free Obsidian sync in 10 minutes

Sync an Obsidian vault to Davflare's WebDAV (`/webdav`) with the community plugin [Remotely Save](https://github.com/remotely-save/remotely-save). Every device shares one copy, no extra server.

1. Deploy Davflare (see Quick start above) and keep the WebDAV switch on in Settings → Features (on by default).
2. Open Settings → **Integrations** → **Obsidian sync**, then click "Copy server" (looks like `https://<your-domain>/webdav/`) and "Copy username". For the password, create a device password under Settings → **Access tokens** → New token → *WebDAV device* (shown once; any username works), or use the owner password (`WEBDAV_PASSWORD`).
3. Obsidian → Settings → Community plugins. In a new vault, first click **Exit Restricted mode** (turns on community plugins); only then does **Browse** appear. Browse, install and enable **Remotely Save**.
4. In Remotely Save settings:
   - Choose A Remote Service: **Webdav**
   - Server Address / Username / Password: from step 2
   - Auth Type: **basic**
   - Depth Header Sent To Servers: keep the default **only supports depth='1'**
   - Remote Base Directory: leave empty (defaults to the vault name, created at the WebDAV root); if your devices use different vault names, set the same single-level name on all of them (no `/`), then click **Confirm** next to the field and **Confirm To Change** in the dialog that follows — the change is not saved otherwise
5. Click "Check Connectivity" → "Check" and wait for the success notice.
6. Click the Remotely Save icon in the left ribbon to sync once. Before the first sync the plugin shows "**HUGE updates on the sync algorithm**": tick both checkboxes and click **Agree** (**Do Not Agree** disables the plugin).
7. Second device: create an **empty vault with the same name** first, configure it with steps 3–5, then sync once to pull down the same content.

Tested (against a local Worker plus the same `webdav` client the plugin uses, replaying Remotely Save 0.5.25's request sequence as two devices syncing both ways): Chinese file names, spaces, special characters such as `+ & ' % #`, nested folders, empty folders, PNG / PDF attachments, 5MB / 12MB files, deletes, file renames, folder renames, and both depth='1' and depth='infinity' listing.

Limits: each file must be under 100MB (Cloudflare's request body limit; a PUT of 100MB or more gets HTTP 413). Set Remotely Save's **Skip Large Files** threshold below 100MB. Remotely Save syncs a rename as "delete old file + upload new file".


## Connect Claude / Cursor MCP in 2 minutes

Point Cursor, Claude Desktop or Claude Code at the same-origin `POST /mcp` with an access token.

1. Deploy Davflare, open Settings → **Access tokens**, leave **API Key** and **MCP** on in Settings → Features, and create a token with the MCP permission.
2. Open Settings → **Integrations** → **AI assistants** and copy or download:
   - **Cursor** → `mcp.json` (`url` + `Authorization: Bearer ${env:DAVFLARE_API_KEY}`)
   - **Claude Desktop** → `claude_desktop_config.json` (`mcp-remote` bridge; set `DAVFLARE_API_KEY` in the environment before launch)
   - **Claude Code** → a `claude mcp add-json` command
3. Restart the client and ask it to call `tools/list`. To try the token first, use the playground at `/playground`.

Details and samples: [docs/agents.md#2-minutes-connect-davflare-to-an-ai-assistant](docs/agents.md#2-minutes-connect-davflare-to-an-ai-assistant) · [`agents/examples/mcp-export/`](agents/examples/mcp-export/).


## Free R2 AI workspace in 2 minutes (official skill)

Point Cursor / Claude / Codex at your Davflare drive so the agent can store files, create share links, and `publish_site` to `sites/{slug}/` — same-origin `/mcp` (~25 tools) + Open API, **no new APIs**.

1. Deploy Davflare; Settings → Features: leave **API Key** + **MCP** on; create a token (Settings → Access tokens).
2. Wire the client: Settings → Integrations → **AI assistants** (or [`agents/examples/mcp-export/`](agents/examples/mcp-export/)). Set `DAVFLARE_API_KEY` — never paste a raw `fd_…` into files.
3. Install the skill:
   ```bash
   npx skills add jamcaaxian/davflare --skill davflare -g -a cursor
   ```
   Or Settings → Integrations → **Agent skill** → Copy / Download `SKILL.md` into `~/.cursor/skills/davflare/`.
4. Ask the agent to `tools/list`, then try `list` / `publish_site` (see [`agents/examples/hello-site/`](agents/examples/hello-site/)).

The **Agent skill** card teaches the agent how to use Davflare; the **AI assistants** card only exports the client config. Details: [docs/agents.md#official-skill](docs/agents.md#official-skill) · [`agents/examples/davflare-skill/`](agents/examples/davflare-skill/) · [`skills/davflare/`](skills/davflare/).

## 10-minute self-hosted Pastebin (Quick paste)

In the web UI, open **Quick paste** from the toolbar (or the mobile Create menu): paste text → pick expiry and an optional extract code → get a share link. Davflare writes a `.txt` in the current folder and reuses `POST /api/shares` — **no new API**.

The landing page shows a monospace preview with one-click copy, plus `.txt` download. Extract codes work like any other share. Handy for code snippets, logs, or notes when people search for a private Pastebin on Cloudflare R2.

From scripts: `PUT /webdav/.../note.txt` then `POST /api/shares`; `Content-Type: text/plain` shares get the paste landing automatically.


## Free R2 backup in 10 minutes (scheduled sync)

Use existing `davflare-cli` sync — no new APIs.

1. `npm i -g davflare-cli` then `davflare login --server https://<your-host>` (or set secrets `DAVFLARE_SERVER` / `DAVFLARE_KEY` in CI).
2. Open Settings → Integrations → **Scheduled backup** → copy a **push** or **pull** crontab line (keys stay in `~/.config/davflare`, never in the line).
3. `crontab -e` and paste; or copy [`agents/examples/backup-cron/github-actions-backup.yml`](agents/examples/backup-cron/github-actions-backup.yml) into your repo workflows.

Samples: [`agents/examples/backup-cron/`](agents/examples/backup-cron/). Sync semantics: [cli/README.md](cli/README.md).


## Software download page in 10 minutes (“Releases on R2”)

Select a folder of installers / zips → **Publish as a download page**. Davflare copies files into `sites/{slug}/`, writes a page with **filename, size, SHA-256**, and optionally renders a sibling `README.md` as release notes. Copy `https://<SITES_HOST>/{slug}/`. Reuses the existing static-site publish flow — **no new API**.

1. Deploy with `SITES_HOST`, leave **Sites** on.
2. In the file manager, open a folder of `.zip` / `.exe` / `.dmg` / … (or select the folder) → **Publish as a download page**.
3. Copy `https://<SITES_HOST>/{slug}/` and share it.

Distinct from public directory, album, docs, podcast RSS, and nav site. Sample: [`agents/examples/folder-downloads/`](agents/examples/folder-downloads/).

## PDF bookshelf in 10 minutes

Select a folder of PDFs (optional EPUBs) → **Publish as a bookshelf**. Davflare copies files into `sites/{slug}/`, builds a bookshelf page with **filename, size, open-in-browser / download**; existing thumbnails become covers. Copy `https://<SITES_HOST>/{slug}/`. Reuses the existing static-site publish flow — **no new API**.

1. Deploy with `SITES_HOST` and keep **Sites** enabled.
2. In the file manager, open a folder of `.pdf` / `.epub` (or select the folder) → **Publish as a bookshelf**.
3. Copy `https://<SITES_HOST>/{slug}/` and share it.

Distinct from download page, docs site, album, podcast RSS, public directory, and nav site. Sample: [`agents/examples/folder-bookshelf/`](agents/examples/folder-bookshelf/).

## Podcast RSS in 10 minutes

Select a folder of audio/video files → **Publish as a podcast**. Davflare copies media into `sites/{slug}/`, writes **RSS 2.0** `feed.xml` (enclosures on `SITES_HOST`), and a simple list player page. Reuses the existing static-site publish flow — **no new API**.

1. Deploy with `SITES_HOST`, leave **Sites** on.
2. In the file manager, open a folder of `.mp3` / `.m4a` / `.mp4` / … (or select the folder) → **Publish as a podcast**.
3. Copy `https://<SITES_HOST>/{slug}/feed.xml` into Apple Podcasts / AntennaPod / Overcast / …

Distinct from album, docs site, public directory, and nav site. Sample: [`agents/examples/podcast-rss/`](agents/examples/podcast-rss/).

## Phone upload in 30 seconds (iOS Shortcuts / Android)

From the Share Sheet, drop a photo or file into free R2. Open Settings → Integrations → **Upload from your phone**: copy the filled-in upload URL / auth headers, build one iOS Shortcut (or paste curl into Android HTTP Shortcuts). Reuses existing `POST /api/upload` (drive folder) and `POST /api/images` (public CDN) — **no new API / MCP**.

Distinct from WebDAV mount, PicGo/ShareX, paste-screenshot image host, and file-request collect links.

Sample: [`agents/examples/mobile-upload/`](agents/examples/mobile-upload/).

## Paste a screenshot, get a CDN link in two seconds

In the **file manager**, **`/images`**, or **Settings → Integrations** (Image host clients card), press **Ctrl/Cmd+V** with a screenshot on the clipboard. Davflare uploads via existing `POST /api/images` — **no new API** — then toasts a one-click copy of `https://<SITES_HOST>/i/{id}`. In the file manager the same paste also queues the file into the current folder.

Text Quick paste stays on the toolbar button (clipboard text → share). Image paste never opens the text Paste dialog.

Sample notes: [`agents/examples/paste-image-host/`](agents/examples/paste-image-host/).

## Markdown image host in 10 minutes

Turn your R2 bucket into a private Markdown image host (PicGo / ShareX / Typora). Reuses `POST /api/images` — **no new APIs**.

1. Deploy with `SITES_HOST`, leave **API Key** and **Image host** on, create an access token (`fd_…`, Settings → Access tokens).
2. Open Settings → Integrations → **Image host clients**:
   - **ShareX** — download `.sxcu`, replace `YOUR_API_KEY`, import.
   - **Typora** — copy the one-line Custom Command curl (replace the key; `$1` is the file).
   - **PicGo / PicList** — install [`picgo-plugin-davflare`](picgo-plugin-davflare/) (local folder, or `picgo install picgo-plugin-davflare` after the owner publishes to npm).
3. Upload a test image (or **Ctrl/Cmd+V** a screenshot in the file manager / `/images` / Settings → Integrations); public URL is `https://<SITES_HOST>/i/{id}`.

Details: [docs/sites.md#markdown-image-host-in-10-minutes](docs/sites.md#markdown-image-host-in-10-minutes) · [`agents/examples/image-host-export/`](agents/examples/image-host-export/) · [`picgo-plugin-davflare/`](picgo-plugin-davflare/).


## Documentation

| Topic | Link |
| --- | --- |
| Deploy (Workers), env vars, Images binding, Pages migration, feature switches, post-deploy `/setup` checklist | [docs/deploy.md](docs/deploy.md) |
| WebDAV clients & limits; **compatibility matrix + litmus** | [docs/webdav.md](docs/webdav.md) · [docs/webdav-clients.md](docs/webdav-clients.md) |
| Open API, auth model and MCP (incl. chat share / zip folder examples, `/playground`) | [docs/API.md](docs/API.md) |
| Static sites & image host; **podcast RSS / download page / paste screenshot / PicGo / phone upload** | [docs/sites.md](docs/sites.md) · [agents/examples/podcast-rss/](agents/examples/podcast-rss/) · [agents/examples/folder-downloads/](agents/examples/folder-downloads/) · [agents/examples/folder-bookshelf/](agents/examples/folder-bookshelf/) · [agents/examples/paste-image-host/](agents/examples/paste-image-host/) · [picgo-plugin-davflare/](picgo-plugin-davflare/) · [agents/examples/image-host-export/](agents/examples/image-host-export/) · [agents/examples/mobile-upload/](agents/examples/mobile-upload/) |
| GitHub Action: deploy a build dir to a site (`uses: jamcaaxian/davflare@main`) | [docs/sites.md#github-action-deploy-to-davflare-site](docs/sites.md#github-action-deploy-to-davflare-site) |
| Agent layouts (`pull` / `push`); MCP one-click export; **official Agents skill** | [docs/agents.md](docs/agents.md) · [skills/davflare/](skills/davflare/) · [agents/examples/davflare-skill/](agents/examples/davflare-skill/) · [agents/examples/mcp-export/](agents/examples/mcp-export/) |
| CLI (`davflare-cli`); scheduled backup (crontab + Actions) | [cli/README.md](cli/README.md) · [agents/examples/backup-cron/](agents/examples/backup-cron/) |
| Chrome extension (install, bookmarks, drive view) | [extension/README.md](extension/README.md) |
| Bookmark portability | [docs/bookmarks-portability.md](docs/bookmarks-portability.md) |
| Architecture, auth model, R2 layout, testing (`npm test`, `npm run test:e2e`, `npm run test:litmus`) | [docs/architecture.md](docs/architecture.md) |

## Development and releases

- `develop` is the development branch; `main` only receives releases.
- `npm run check` runs every check on your machine before a push: typecheck, lint, format, unit tests, build + API e2e (+ the WebDAV litmus when Docker is running), the CLI's tests and the extension package. GitHub Actions is not needed; [the CI workflow](.github/workflows/ci.yml) runs the same checks only when started by hand.
- `npm run release -- X.Y.Z` releases from a clean, pushed `develop`: it sets the version, runs `npm run check`, merges into `main`, tags `vX.Y.Z`, pushes, creates a **draft** GitHub Release with the Chrome extension (`davflare-extension-vX.Y.Z.zip`, through `gh`) and deploys with wrangler. Publish the draft on GitHub. `DRY_RUN=1` stops before anything changes; `SKIP_DEPLOY=1` leaves the deploy out.

## Relationship to the original project

Davflare started from [fanchenggang/Davflare](https://github.com/fanchenggang/Davflare) (this repository's baseline is its commit `79d16fd`), and we are grateful to its author. It is now developed independently here, with its own features and roadmap.

- **v2 is a full rewrite** (Workers + Static Assets, React, Tailwind, shadcn/ui) that **keeps every feature of the original**. The Open API, WebDAV behaviour, MCP tool names and arguments, and the R2 data layout are compatible, so an install of the original can be switched over with zero migration: see [docs/deploy.md](docs/deploy.md#migrating-from-the-pages-version).
- **Selective sync both ways**: we sometimes bring over new features from the original, and well-made changes from here may be offered back to it as pull requests.
- **License**: unchanged from the original, [MIT](./LICENSE). The original copyright (Siyu Long) and permission notice stay in `LICENSE`, next to the v2 author's line (jamcaaxian).

## Acknowledgments

- [fanchenggang/Davflare](https://github.com/fanchenggang/Davflare) by [fanchenggang](https://github.com/fanchenggang): the project Davflare grew out of.
- [longern/FlareDrive](https://github.com/longern/FlareDrive) by [longern](https://github.com/longern) — original fork; this project has been fully rewritten since. Internal object prefix is still `_$flaredrive$/`.
- [r2-webdav](https://github.com/abersheeran/r2-webdav) by [abersheeran](https://github.com/abersheeran) — WebDAV implementation.
- [HamHome](https://github.com/bingoYB/ham_home) by [bingoYB](https://github.com/bingoYB) — bookmark library UX was inspired by this open-source reference.

## License

[MIT](./LICENSE)

