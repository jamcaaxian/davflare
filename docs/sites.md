# Static sites

Serve folders from R2 as public websites on a **separate hostname**. Same Worker as the drive; routing is by `Host`. Never serve site HTML on the drive origin — uploaded pages could read `localStorage` login state.

## Enable

1. Bind a custom domain to the same Worker: `sites.<your-domain>` (dashboard: your Worker → Settings → Domains & Routes → Add → Custom domain, or add a second `{ "pattern": "sites.<your-domain>", "custom_domain": true }` entry to `routes` in `wrangler.jsonc`).
2. Set the variable `SITES_HOST=sites.<your-domain>` (exact hostname, no `https://`) in the dashboard (Variables and Secrets) or under `vars` in `wrangler.jsonc`.
3. Redeploy if you changed `wrangler.jsonc`. If `SITES_HOST` is empty, static hosting stays off; `/setup` shows a warning until it is set.

> `SITES_HOST` must be a hostname you do **not** use to open the drive. If you point it at the drive's own domain, site content shadows every GET/HEAD on that host and takes the manager offline (`/setup` flags this as red).

The drive host is unchanged. `/api`, `/mcp`, and `/webdav` are not exposed on the sites host, which only answers `GET` and `HEAD`.

On this host, `/i/{id}` (image host) is matched **first**, then slug static sites. The image-host and sites feature switches are independent: sites off still serves `/i/{id}` when image host is on; image host off 404s `/i/*` even if sites is on. Image blobs are stored at `_$flaredrive$/img/{id}`, not under `sites/`.

## Publish

Upload a folder to `sites/{slug}/` (web file manager **Publish as a website**, the Sites page's **Deploy a zip**, Open API, MCP `mkdir` + `upload`, MCP `publish_site` from a drive folder, or `davflare sites publish ./dist --slug <slug>` / davflare-cli cp/sync). `{slug}` is `[a-z0-9][a-z0-9-]{0,62}`.

```
sites/blog/index.html
sites/blog/style.css
```

Then open `https://sites.<your-domain>/blog/` (or `/blog/style.css`). Missing files 404. Directory URLs resolve to `index.html`. There is no deployment per site; to publish from CI use the [GitHub Action](#github-action-deploy-to-davflare-site).

## GitHub Action (Deploy to Davflare Site)

Publish a build directory from CI with the official composite action (`action.yml` at the repo root; it builds and runs `davflare sites publish` from the action checkout — no npm install needed).

1. In the drive web UI create an access token (Settings → Access tokens → *Scripts & Open API*).
2. In your repo: **Settings → Secrets and variables → Actions** → add `DAVFLARE_URL` (e.g. `https://drive.example.com`, include `https://`) and `DAVFLARE_API_KEY`.
3. Add a workflow:

```yaml
# .github/workflows/deploy-site.yml
name: Deploy site
on:
  push:
    branches: [main]
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci && npm run build        # produces dist/
      - name: Deploy to Davflare Site
        id: davflare
        uses: jamcaaxian/davflare@main
        with:
          path: dist
          slug: my-site
          url: ${{ secrets.DAVFLARE_URL }}
          api-key: ${{ secrets.DAVFLARE_API_KEY }}
      - run: echo "Live at ${{ steps.davflare.outputs.url }}"
```

| Input | Required | Description |
| --- | --- | --- |
| `path` | yes | Build output directory (relative to the workspace), e.g. `dist` |
| `slug` | yes | Site slug `[a-z0-9][a-z0-9-]{0,62}` → `https://<SITES_HOST>/<slug>/` |
| `url` | yes | Davflare instance URL (from a secret) |
| `api-key` | yes | Davflare access token (from a secret) |

| Output | Description |
| --- | --- |
| `url` | Public site URL (also printed in the log, as a notice and in the job summary; empty if the instance has no `SITES_HOST`) |

- **Key safety:** the key is passed to the CLI only through an environment variable (never argv), registered with `::add-mask::`, and the script never uses `set -x`.
- **Fails loudly:** a wrong/expired/revoked key fails the step with `Davflare API key rejected (401)` before anything is uploaded; empty `path`/`slug`/`url`/`api-key`, a missing or empty build directory, an invalid slug or an unreachable instance also fail with a clear message.
- Requires Node.js ≥ 18 on the runner (preinstalled on GitHub-hosted runners). Same semantics as `davflare sites publish`.
- Tip: pin a commit SHA instead of `@main` for reproducible builds. Optional README badge: `[![Deploy site](https://github.com/<owner>/<repo>/actions/workflows/deploy-site.yml/badge.svg)](https://github.com/<owner>/<repo>/actions/workflows/deploy-site.yml)`.
- Manual demo workflow: [`docs/examples/deploy-site-demo.yml`](examples/deploy-site-demo.yml) — copy it to `.github/workflows/`, then **Actions → Deploy site demo → Run workflow** (`workflow_dispatch` only; skips with a notice when the two secrets are not set).

## Publish kinds, management API and UI

The file manager offers **Publish as a …** for a selected folder (or files), and the **Sites** page (`/sites`) lists every site with its kind, source folder and size, and offers **Deploy a zip**, single-page (SPA) mode, an optional access password, an optional custom hostname, and delete. "Manage files" opens `sites/<slug>/`. The kinds are:

| Kind | Result | `POST /api/sites` body |
| --- | --- | --- |
| Website | The folder's files, as they are | `{slug, source}` |
| Album | Photo gallery with a lightbox, serving web-sized renditions. Originals (and their EXIF/GPS) stay private unless you opt in (`includeOriginals`, "Also publish the originals") | `{slug, album: {files, title?, lang?, includeOriginals?}}` |
| Directory | Download list of a folder's files; subfolders stay private | `{slug, dir: {phase: "plan" \| "copy" \| "finish", …}}` (batched) |
| Docs | Markdown notes rendered as a docs site with a table of contents and their images | `{slug, docs: {phase: "plan" \| "put" \| "copy" \| "finish", …}}` (batched) |
| Podcast | `feed.xml` (RSS 2.0) plus a player page | `{slug, podcast: {files, title?, description?}}` |
| Downloads | Download page with name, size, SHA-256; optional README as notes | `{slug, downloads: {files, readmeKey?}}` |
| Bookshelf | PDF / EPUB shelf with covers | `{slug, bookshelf: {files}}` |
| Link page | Hand-made link groups | `{slug, nav: {groups, title?}}` |

- `GET /api/sites` lists sites (`?stats=1` adds a cached object count and size; `&slug=` limits it to one). v2 entries also report `kind`, `source`, `title`, `cover` and `updatedAt`. `GET /api/sites?check=<slug>` reports whether a slug exists and what it holds (the publish dialogs use it to warn before overwriting).
- `POST /api/sites {slug, source}` publishes a drive folder as a **plain** static site: it copies the files, **removes files that an earlier publish of the slug wrote and the source no longer has**, and turns a generated site (album, directory, docs, podcast, downloads, bookshelf) back into a plain one. SPA mode, password and hostname are kept. 404 if the Sites switch is off. MCP `publish_site` does the same.
- `POST /api/sites {slug, prepareStatic: true}` clears what a generated publish wrote, before a zip deploy uploads straight into `sites/<slug>/`.
- `POST /api/sites {slug, spa: true}` toggles SPA fallback; `{slug, hostname: "blog.example.com"}` sets a custom hostname (`null` or empty clears it; the site must already exist); `{slug, password}` sets an access password (`null` or empty clears it; never echoed back).
- `DELETE /api/sites?slug=blog` removes all site files (the config stays, so a redeploy keeps the SPA flag); add `&purge=1` to also delete the config and hostname.
- MCP: `sites_list`, `sites_config`, `sites_delete`, `publish_site` (same handlers).
- Auth: the owner or a token with the `api` scope; tokens with a `root` must cover `sites/{slug}` and every source folder.
- SPA fallback: on a final miss, `spa=true` serves `sites/<slug>/index.html` with 200; otherwise a custom `sites/<slug>/404.html` is served with status 404 when present.
- A site password is HTTP Basic (any username); wrong guesses are rate-limited.

## Custom hostname (per slug)

Optional: bind a hostname such as `blog.example.com` to one slug so the site is served at the **domain root** (`https://blog.example.com/`), not at `https://sites.<domain>/blog/`.

1. In **Sites** (`/sites`), open the slug's custom-domain settings and set the hostname (or `POST /api/sites` with `{"slug":"blog","hostname":"blog.example.com"}`; `hostname: null` clears it).
2. DNS: create a **CNAME** for that hostname pointing at the drive's hostname.
3. Cloudflare Dashboard → your Worker → Settings → Domains & Routes → add the **same** hostname as a **Custom domain**, so the Worker receives it and Cloudflare issues the certificate.
4. Wait for the domain to become Active, then open `https://blog.example.com/` (root). Path-based `SITES_HOST` URLs keep working.

Rules:

- One hostname → one slug (409 if already taken).
- Hostname must be a DNS name with at least one dot (`blog.example.com`); it cannot equal `SITES_HOST`.
- Do **not** use your drive/manager hostname — the custom-host middleware would shadow the app.
- Coexists with site access password: Host resolve → Basic Auth gate → content (same order as a future `_redirects` hook).
- `/api`, `/webdav`, `/mcp`, `/share`, and `/collect` on a custom hostname are not remapped to site files (reserved for the drive product).

## Site index and the trash

Publishing a public directory, album, docs site or nav page writes a generated `index.html` at the site root, and folder re-publishes clean up files the previous generated site owned. If the existing `index.html` was not written by Davflare (uploaded by hand, uploaded while a publish was in progress, or copied in from a folder), it is moved to the **trash** before being overwritten or cleaned up, so you can restore it from there. Generated pages are tagged and are replaced or deleted directly.

- **What is protected**: only the site-root `sites/{slug}/index.html`. Files in subfolders and other cleaned-up files are still deleted directly (sending each one to the trash would blow the free plan's per-request budget and flood the trash). A plain folder publish still overwrites site files with same-named files from the source folder, `index.html` included.
- **Old index from before the upgrade**: an index generated before this release carries no tag, so Davflare cannot tell it generated it; the first re-publish moves it to the trash once, as if it were hand-made. Every index written afterwards is tagged and won't be moved again. This is harmless; delete it from the trash if you don't need it.
- **Restore conflicts**: if the site root currently has a generated index, restoring `index.html` from the trash fails with `目标位置已存在：sites/{slug}/index.html` ("target already exists"; the server message is Chinese-only) and does not overwrite it. First do a plain publish from a folder without an `index.html` (which removes the generated index) or delete `sites/{slug}/index.html` in the drive, then restore.
- **Retention**: trash entries are kept for **30 days** by default, controlled by `TRASH_RETENTION_DAYS` (`-1` disables automatic purging). Expired entries are purged when the trash is opened and by the daily cron trigger.
- **Deleting a site skips the trash**: deleting a site from the sites list (including a full delete that also removes its config) deletes every object under `sites/{slug}/` directly; nothing goes to the trash.

## Caching

Site responses are `Cache-Control: public, no-cache` (`private, no-cache` behind a password): browsers and the edge revalidate every time and get a cheap `304` when nothing changed, so password, site-type and content changes apply on the next request. The serving rules (forced download, password) are part of the `ETag`, `Last-Modified` also covers the site's manifest (and the moment a generated site was switched back to a plain one), and html/svg/xml/js are sent with `CDN-Cache-Control: no-store`, so an old inline copy is never revalidated after a site switches to a docs site, public directory or album.

Two zone settings on the sites hostname can override this:

- **Browser Cache TTL** (Caching → Configuration) defaults to 4 hours on many zones and rewrites `no-cache` on css/images/fonts to `max-age=14400`, so visitors may not revalidate for hours (html/svg/xml/js carry `CDN-Cache-Control: no-store` and keep `no-cache`). Set it to **Respect Existing Headers**, or add a Cache Rule for the sites hostname that does the same.
- **Email Obfuscation** (Scrape Shield, on by default) strips `ETag` from HTML. Pages then revalidate with `Last-Modified` / `If-Modified-Since` instead, which still works; turn it off for the sites hostname if you prefer ETags.

## Security

- `SITES_HOST` must differ from the drive's own hostname (see the warning above): when they match, the sites middleware intercepts all GET/HEAD requests on that host.
- Different origin from the file manager: site JS cannot read drive credentials.
- All slugs share the sites origin (`sites.domain/a/` and `/b/`). Fine for one owner; do not host untrusted third-party HTML on the same sites host.
- Do not put API keys in the uploaded HTML.

## Markdown image host in 10 minutes

Use the same `POST /api/images` + an access token from Markdown editors — **no new APIs**.

1. Bind `SITES_HOST`, leave **API Key** and **Image host** on in Settings, create an access token.
2. Export clients from Settings → Integrations → **Image host clients** (or copy from [`agents/examples/image-host-export/`](../agents/examples/image-host-export/)):
   - **ShareX** — `.sxcu` with Binary body, `Authorization` / `X-Api-Key`, `X-File-Name: {filename}`, URL `{json:url}`. Replace `YOUR_API_KEY` before import.
   - **Typora** — Custom Command one-liner (`curl` + `sed` to print `url`); `$1` is the local path.
   - **PicGo / PicList** — [`picgo-plugin-davflare`](../picgo-plugin-davflare/): set Site URL (drive origin) + an access token. Local install from the folder, or `picgo install picgo-plugin-davflare` after the repo owner runs `npm publish` in that package (**bots must not publish**).
3. Upload once; expect `https://<SITES_HOST>/i/{id}` (and Markdown `![](url)` from the API response).

Raw curl (same as Typora / scripts):

```bash
curl -X POST "https://<your-domain.com>/api/images" \
  -H "Authorization: Bearer <apiKey>" \
  -H "X-File-Name: shot.png" \
  --data-binary @shot.png
```


## Software download page (“Releases on R2”)

Select an installer/zip folder → **Publish as a download page**. Writes `sites/{slug}/index.html` listing **filename, size, SHA-256**; optional sibling `README.md` becomes release notes. Same `POST /api/sites` surface as album/dir/docs/podcast (`downloads` payload) — **no new API**. Sample: [agents/examples/folder-downloads/](../agents/examples/folder-downloads/).

## PDF library / ebook bookshelf

Select a PDF (optional EPUB) folder → **Publish as a bookshelf**. Writes `sites/{slug}/index.html` listing **filename, size, open-in-browser / download**; existing thumbnails become covers. Same `POST /api/sites` surface (`bookshelf` payload) — **no new API**. Sample: [agents/examples/folder-bookshelf/](../agents/examples/folder-bookshelf/).

## Podcast / RSS from a media folder

Select an audio/video folder → **Publish as a podcast**. Writes `sites/{slug}/feed.xml` (RSS 2.0 enclosures on `SITES_HOST`) plus a list player page. Same `POST /api/sites` surface as album/dir/docs — **no new API**. Sample: [agents/examples/podcast-rss/](../agents/examples/podcast-rss/).

## Paste screenshot → image host

In the file manager, `/images`, or Settings → Integrations (Image host clients), press **Ctrl/Cmd+V**: clipboard images go through existing `POST /api/images`, and the toast one-click-copies `https://<SITES_HOST>/i/{id}`. In the file manager the same paste also queues into the current folder. Does not conflict with toolbar Quick paste (text). Sample: [agents/examples/paste-image-host/](../agents/examples/paste-image-host/).

## Image host UI

Upload images in the drive UI (`/images`): drag/drop, copy the public URL or Markdown `![](url)`, list and delete. Blobs live at `_$flaredrive$/img/{id}` with an unguessable id (not the original filename). Public URL is only `https://<SITES_HOST>/i/{id}` (no scheme in `SITES_HOST`). SVG is served as a download (`Content-Disposition: attachment` + `nosniff`), never as a navigable document.

On the sites host, `/i/{id}` is matched **before** slug static sites. The image-host switch is independent of the sites switch: sites off + image host on → slugs 404 but `/i/{id}` works; image host off → `/i/*` 404 even if sites is on. If `SITES_HOST` is unset, the switch can still exist but the UI tells you to bind the host first.
