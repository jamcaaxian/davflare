# WebDAV

[English](webdav.md) | [中文](webdav.zh-CN.md)

← [README](../README.md)

Endpoint: `https://<your-domain.com>/webdav/`

Use any WebDAV client (for example [Cx File Explorer](https://play.google.com/store/apps/details?id=com.cxinventor.file.explorer) or [BD File Manager](https://play.google.com/store/apps/details?id=com.liuzho.file.explorer)). Fill in the endpoint plus one of these credentials (HTTP Basic):

- **A device password (recommended).** In Settings → **Access tokens**, choose *New token* → *WebDAV device*. The token is shown once; use it as the **password** with any username. Each device gets its own revocable password, which can be **read-only**, **limited to one folder** (the client then sees only that folder) and given an **expiry**. Any token with the `webdav` scope works the same way.
- **The owner credentials**, `WEBDAV_USERNAME` / `WEBDAV_PASSWORD` from your deployment.

Settings → **WebDAV** shows the address, whether public read is on, and step-by-step guides for Finder, Windows, iOS, Android, rclone, Obsidian and Legado with your address filled in; it never shows the password.

Each file must be under **100MB** (Cloudflare's request body limit; Davflare rejects a PUT of 100MB or more). Oversized PUTs return **HTTP 413** (Chinese message: use the web uploader). Upload large files through the web UI, which supports chunked uploads.

Behavior to know:

- Turning the **WebDAV** switch off (Settings → Features) makes `/webdav` answer 404 to external clients; the web app is unaffected. Turning **API Key** off also rejects device passwords.
- `WEBDAV_PUBLIC_READ=1` allows anonymous `GET`, `HEAD`, `PROPFIND`, `OPTIONS`.
- A URL with `?exp=…&sig=…` is a signed file link from `GET /api/file-link` (owner): `GET`/`HEAD` of that one file for one to two hours, without credentials. The browser extension streams media through them.
- `DELETE` through WebDAV moves the item to the **trash** (the same one as the web app), so a misbehaving sync client is recoverable. `DELETE` on the root answers 403, and deleting a tree of more than 3000 objects is refused (507) before anything changes.
- A client that sends `X-OC-Mtime` on `PUT` sets the file's modification time.

## Mount with rclone (optional)

1. In rclone: `rclone config` → New remote → type `webdav` → URL `https://<your-domain.com>/webdav/` → vendor `other` → user = anything, pass = a device password (or the owner `WEBDAV_USERNAME` / `WEBDAV_PASSWORD`).
2. Leave the WebDAV switch on in Settings → Features.
3. `rclone ls davflare:` (or whatever you named the remote) should list the drive root.

Deploy / env vars: [deploy.md](./deploy.md).

## Client compatibility

Measured client matrix (rclone, litmus, Remotely Save, Legado, …) and litmus CI: [webdav-clients.md](./webdav-clients.md).
