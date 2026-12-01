# Deploy

[English](deploy.md) | [中文](deploy.zh-CN.md)

← [README](../README.md)

Davflare v2 is **one Cloudflare Worker** with Static Assets: the Worker serves the web app, `/api`, `/webdav`, `/mcp`, `/share`, `/collect`, and the sites/image host. Metadata lives in your R2 bucket, so there is nothing else to provision.

## Requirements

- A Cloudflare account on the Workers **paid** plan (the code assumes paid limits: 30 s CPU per request, 10,000 subrequests) with R2 enabled.
- Node.js 22.12+ and a clone of this repository (`git clone https://github.com/jamcaaxian/davflare.git`).
- `npx wrangler login` (or `CLOUDFLARE_API_TOKEN` in CI).

## Deploy from scratch

1. Install and create a bucket (skip the second command if you already have one):

   ```bash
   npm ci
   npx wrangler r2 bucket create <your-bucket>
   ```

2. Edit `wrangler.jsonc`:
   - `r2_buckets[0].bucket_name`: your bucket (the binding name stays `BUCKET`).
   - `routes`: replace the example custom domain with yours, or delete the `routes` block to use only `<name>.<account>.workers.dev`. Set `workers_dev` to `false` if you do not want the `workers.dev` URL.
   - `name`: the Worker name (default `davflare`).

3. Set the owner credentials as secrets (never put them in `wrangler.jsonc`):

   ```bash
   npx wrangler secret put WEBDAV_USERNAME
   npx wrangler secret put WEBDAV_PASSWORD
   ```

   They are the web sign-in and the WebDAV Basic credentials. Use a long random password: `/setup` warns below 12 characters.

4. Deploy:

   ```bash
   npm run deploy      # npm run build && wrangler deploy
   ```

   `wrangler deploy` also creates the custom domain from `routes` (the zone must be on the same Cloudflare account) and the daily cron trigger.

5. Open the URL, sign in, then open `/setup` (also under Settings → Storage & about → Run check) and fix anything that is red.

Cloudflare's Git integration (Workers Builds) works too: build command `npm run build`, deploy command `npx wrangler deploy`. Secrets and variables are then set in the dashboard.

## What `wrangler.jsonc` configures

| Setting | Purpose |
| --- | --- |
| `assets` (`ASSETS`, `run_worker_first`, SPA fallback) | The web app. The Worker sees every request first and decides per host and path. |
| `r2_buckets` → `BUCKET` | The drive. |
| `ratelimits` → `AUTH_LIMITER` (10/min), `PUBLIC_LIMITER` (120/min) | Edge rate limits per client IP: sign-in and passkey attempts, share extract-code guesses, file-request uploads, site passwords. No dashboard setup needed. |
| `images` → `IMAGES` | Server-side thumbnails (below). |
| `triggers.crons` (`23 3 * * *`, UTC) | Daily maintenance: trash retention, expired sessions, stale multipart uploads, collect staging, orphaned thumbnails. |
| `keep_vars: true` | Variables you set in the dashboard survive deploys. |
| `vars.WEBDAV_PUBLIC_READ` | Declared here (`"0"`), so change it in this file rather than the dashboard. |

## Variables and secrets

| Name | Kind | Default | Meaning |
| --- | --- | --- | --- |
| `WEBDAV_USERNAME`, `WEBDAV_PASSWORD` | secret | none (required) | Owner credentials. Empty means sign-in and owner Basic auth are impossible (fail closed). To change the password, run `wrangler secret put WEBDAV_PASSWORD`, then sign out other devices in Settings → Sign-in & security. |
| `SITES_HOST` | variable | unset | Hostname (no `https://`) that serves published sites and the image host. Must differ from the drive's hostname. Bind it to the Worker as a custom domain too. |
| `TRASH_RETENTION_DAYS` | variable | `30` | Days before trash entries are purged. A negative number never purges, `0` purges on the next pass. |
| `WEBDAV_PUBLIC_READ` | variable | `0` | `1` allows anonymous `GET`, `HEAD`, `PROPFIND`, `OPTIONS` on `/webdav`. |

Set `SITES_HOST` and `TRASH_RETENTION_DAYS` in the dashboard (Workers & Pages → your Worker → Settings → Variables and Secrets) or add them under `vars` in `wrangler.jsonc`. Static hosting stays off while `SITES_HOST` is empty; see [sites.md](./sites.md).

## Server-side thumbnails (Images binding)

`images.binding = "IMAGES"` lets the Worker build photo thumbnails itself (`POST /api/thumbs/generate`), so the browser never downloads originals just to make a grid. Cloudflare Images includes 5,000 unique transformations a month for free. When the quota is spent, the binding is missing, or a file is not a raster photo (video, RAW, SVG, AVIF), the request fails and the browser generates and uploads the thumbnail instead. Nothing is charged. Delete the `images` block to turn the server path off.

## Migrating from the Pages version

Nothing in the bucket changes: v2 reads the same keys, token records, shares, collect links, sites and thumbnails. The cutover is only about the compute side.

1. Check out v2 and point `wrangler.jsonc` at the **same bucket** the Pages project used (`bucket_name`; buckets cannot be renamed). Note the old `wrangler.toml` used `pages_build_output_dir` and bucket name `webdav` by default; the bucket is whatever you bound to `BUCKET` in the Pages project.
2. Re-enter the credentials as Worker secrets with the **same values**: `wrangler secret put WEBDAV_USERNAME` and `WEBDAV_PASSWORD`. Pages env vars are not shared with Workers. Copy `SITES_HOST`, `TRASH_RETENTION_DAYS` and `WEBDAV_PUBLIC_READ` the same way.
3. Run `npm run deploy` and check the `workers.dev` URL (if enabled) first. Existing API keys keep working; they are treated as `api` + `mcp` tokens.
4. Move the domains. A hostname can be attached to only one project: remove the drive's custom domain from the Pages project, then deploy with it in `routes` (or add it under the Worker's Settings → Domains & Routes). Do the same for `SITES_HOST` and for every per-site custom hostname you set in Sites (v2 serves them from the Worker as well).
5. Verify with `/setup`, then delete the Pages project when you are happy.

Things that behave differently after the move:

- Page URLs are paths now (`/files/…`, `/settings/access`). Old `#/…` and `?p=` links are rewritten automatically.
- The web app signs in with an HttpOnly session cookie. The old browser-stored password is gone; sign in again. Passkeys are optional (Settings → Sign-in & security) and bind to the hostname, so register them again if the domain changes.
- Scripts that sent the owner's Basic credentials keep working. Prefer access tokens (Settings → Access tokens) for scripts and per-device WebDAV passwords.
- Trash entries are purged by a daily cron as well as when the trash is opened (Pages had no scheduled trigger).

## Local development

```bash
npm run dev          # Vite dev server with the Worker running in workerd; R2 is simulated in .wrangler/state
npm run preview      # production build served locally
npm test             # unit and integration tests
npm run test:e2e     # API contract suite against a local Worker (+ WebDAV litmus when installed)
```

Create `.dev.vars` (gitignored) with `WEBDAV_USERNAME=…` and `WEBDAV_PASSWORD=…` (optionally `SITES_HOST`). Delete `.wrangler/state` to reset local data.

## Feature switches

Owner-only Settings → Features persist five flags in R2 at `_$flaredrive$/config.json` (they survive deploys; they are not in `wrangler.jsonc`). Default: all **on**.

| Switch | Off means |
| --- | --- |
| WebDAV | `/webdav` answers 404 to everything except the signed-in web app. External clients cannot mount the drive. |
| MCP | `POST /mcp` answers 404 (also for the owner and the playground). |
| API Key | Access tokens of every kind are rejected (401), including device WebDAV passwords and MCP tokens. The web app and owner Basic credentials keep working. **MCP also becomes 404.** |
| Sites | The Sites page is hidden, slug sites on `SITES_HOST` answer 404, publishing is refused. Objects under `sites/` are kept. |
| Image host | The image-host UI is hidden and `/i/*` on `SITES_HOST` answers 404. Stored images are kept. |

Sites and the image host also need `SITES_HOST`. Stored files are never deleted when a switch is turned off.

## Post-deploy check (`/setup`)

`/setup` (owner only; also `GET /api/setup`) runs these probes in-process and shows a fix hint for each one that fails:

| Check | Green means | Common fix |
| --- | --- | --- |
| R2 | A probe object was written, read back and deleted | `BUCKET` binding or bucket name is wrong |
| WebDAV | `PROPFIND` through the Worker answers 207 | WebDAV switch is off (skipped) |
| Feature switches | Lists which switches are off | |
| `SITES_HOST` | Set, a valid hostname, different from the drive host | Warns when unset; red when equal to the drive host |
| MCP | `tools/list` works with a short-lived probe token | MCP or API Key switch is off |
| Credentials | `WEBDAV_USERNAME` / `WEBDAV_PASSWORD` set | Warns below 12 characters |
| HTTPS | Reached over HTTPS | Red on plain HTTP outside localhost |
| Assets | The web app is served by the Worker | Run `npm run build`, then deploy again |

When everything applicable is green, the page offers a Cursor `mcp.json` snippet with a `<apiKey>` placeholder.

## Troubleshooting

- **Sign-in answers 403 `not_configured`**: the two secrets are missing. Set them and redeploy.
- **`wrangler deploy` complains about the custom domain**: the hostname is still attached to the old Pages project or to another Worker, or its zone is not on this account.
- **Login works but WebDAV answers 401 or 404**: wrong username or password, the WebDAV switch is off, or the token has no `webdav` scope.
- **Uploads fail at 100 MB**: Cloudflare caps a request body at 100 MB on most plans. The web app switches to chunked uploads at 50 MB; WebDAV PUT of 100 MB or more gets 413, so use the web app or `davflare-cli` for big files.
- **Thumbnails appear slowly**: the free Images quota is used up and the browser is generating them (see above).
- **Sites or `/i/…` links 404**: `SITES_HOST` unset, the Sites or Image host switch is off, or the hostname is not bound to the Worker.
- **`*.workers.dev` unreachable from mainland China**: use a custom domain. Measured routing and speed notes are in [refactor/status.md](refactor/status.md#speed-measured-2026-11-24); `/cdn-cgi/trace` on your domain shows which colo serves you.

See also [webdav.md](./webdav.md), [sites.md](./sites.md), [API.md](./API.md), [architecture.md](./architecture.md).
