# WebDAV client compatibility

[English](webdav-clients.md) | [中文](webdav-clients.zh-CN.md)

← [WebDAV](webdav.md) · [README](../README.md)

Only rows we have **actually exercised** are marked pass/fail. Anything not run here is **待验证** (unverified) — we do not invent results.

Endpoint: `https://<your-domain>/webdav/` · Auth: Basic (owner `WEBDAV_USERNAME` / `WEBDAV_PASSWORD`, or a device password with any username; see [webdav.md](webdav.md)) · Per-file limit: **&lt; 100MB**.

The client rows below were run on 2026-10-13 against the previous (Pages) implementation. v2 re-implements WebDAV with the same behavior and ports its protocol tests; only the litmus suites were re-run on v2 (see below). Re-verify a client against v2 before relying on a row.

## Matrix (as of 2026-10-13)

| Client | Version / how tested | Result | What we ran |
| --- | --- | --- | --- |
| **rclone** | CLI **1.75.2**, `vendor=other` | ✅ Pass | Against a local Worker (previous implementation): `mkdir` / `copy` / `ls` / `cat` / `moveto` / `delete` / `purge`; Chinese file names; 1 MiB binary |
| **litmus** | Debian package **0.13**, on v2 (Workers) | ✅ Pass, all five suites (104/104) | `basic` `copymove` `props` `locks` `http`, run against a local Worker (result recorded in [refactor/status.md](refactor/status.md)). CI runs the first three — see [litmus](#litmus) |
| **Obsidian · Remotely Save** | Plugin **0.5.25** request sequence (local `webdav` client + README replay) | ✅ Pass | OPTIONS (CORS) → MKCOL → PUT (incl. Chinese / spaces) → PROPFIND Depth 1 & infinity → rename/delete; also documented in [README](../README.md#free-obsidian-sync-in-10-minutes) |
| **阅读 / Legado** | Android app; fix in PR #175 (upstream) | ✅ Pass (author device) | Needs `d:`-prefixed DAV XML (`<d:multistatus xmlns:d="DAV:">`). Author verified backup/restore on device after merge. This environment has no Android GUI — we only re-checked the `d:` PROPFIND shape locally |
| **Cyberduck** | Desktop GUI | 待验证 | Not runnable in this headless box |
| **Zotero** (WebDAV sync) | Desktop | 待验证 | Needs GUI / Zotero account flow |
| **Joplin** (WebDAV sync) | Desktop / mobile | 待验证 | Needs GUI |
| **Cx File Explorer** / **BD File Manager** | Android | 待验证 | Mentioned as examples in [webdav.md](webdav.md); no device here |
| **WinSCP** / **Mountain Duck** / **macOS Finder** | Desktop | 待验证 | No GUI |

## litmus

```bash
# local (uses a `litmus` binary if installed, else Docker)
npm run test:litmus
# all five suites
TESTS="basic copymove props locks http" npm run test:litmus
# or reuse an existing build
SKIP_BUILD=1 npm run test:litmus
```

CI: the [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) **E2E** job runs `npm run test:e2e`, which starts the production bundle locally, runs `scripts/api-e2e.sh` and then litmus (`basic copymove props`; litmus is installed with `apt`). Set `LITMUS=0` to skip litmus locally.

### Results on v2

| Suite | Result | Notes |
| --- | --- | --- |
| `basic` | 16/16 | |
| `copymove` | 13/13 | |
| `props` | 30/30 | Dead properties / PROPPATCH |
| `locks` | 41/41 | Class 2 locking |
| `http` | 4/4 | |

(The Pages implementation scored 39/41 on `locks` and 3/4 on `http`.) Re-run all five suites locally if you change locking or request handling.

## rclone quick check

```bash
rclone config   # type webdav, URL …/webdav/, vendor other, user = anything, pass = a device password (or the owner password)
rclone ls davflare:
rclone copy ./notes/ davflare:notes/
```

## Contributing results

If you verify a 待验证 client, open a PR that updates **both** language files with: client name, version, date (Asia/Shanghai), and the exact ops you ran (list / upload / download / rename / delete). Do not mark pass without that evidence.
