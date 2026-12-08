# Davflare 开放接口

[English](API.md) | [中文](API.zh-CN.md)

← [README](../README.zh-CN.md)

接口契约在 [`shared/api/*.ts`](../shared/api/)（每个文件顶部的注释列出端点、状态码和数据形状）；本页是使用指南。示例里 `<apiKey>` 表示访问令牌，`<your-domain.com>` 表示你的网盘域名。

## 鉴权方式

按下面的顺序，第一个出现的凭据生效：

| 方式 | 谁在用 | 说明 |
| --- | --- | --- |
| 会话 Cookie（`__Host-df_session`，纯 HTTP 下是 `df_session`） | 网页端和 `/playground` | 由 `POST /api/auth/login` 或通行密钥创建。HttpOnly、`SameSite=Lax`，30 天滑动过期。不安全方法（`POST PUT PATCH DELETE` 和 WebDAV 的各个动词）必须带同源的 `Origin`（或 `Referer`），否则 **403** `csrf`。 |
| `Authorization: Basic`，用户名密码是主账号 `WEBDAV_USERNAME` / `WEBDAV_PASSWORD` | 脚本、`curl -u` | 拥有者的全部权限。 |
| `Authorization: Basic`，**密码填访问令牌**（用户名随意） | WebDAV 客户端、每台设备单独的密码 | 受该令牌的 scope、只读和文件夹限制约束。 |
| `Authorization: Bearer <apiKey>` 或 `X-Api-Key: <apiKey>` | 脚本、`davflare-cli`、PicGo、MCP 客户端 | 访问令牌。 |

**访问令牌**（设置 → 访问令牌，或 `/api/keys`）是 `fd_…` 字符串，服务端只存 SHA-256，完整密钥只显示一次。每个令牌有：

- **scope**：`api`（下面的开放接口）、`mcp`（`/mcp`）、`webdav`（`/webdav`）。v2 之前创建的密钥是 `api` + `mcp`。缺少所需 scope 返回 **403**。
- **readOnly**：拒绝所有写操作（**403** `read_only`）。
- **root**：令牌被限制在某个文件夹内；范围之外的内容对它「不存在」（写入返回 **403** `outside_root`，读取返回 not-found，列表中不出现）。
- **有效期**：可选；过期的令牌返回 **401**。
- **kind**：`api` 或 `device`（`device` 令牌默认只有 `webdav` scope，在界面里归入「WebDAV 设备」）。

下表标「拥有者」的端点，令牌访问一律返回 **401**。缺少或无效的凭据返回 **401**。

若 **API Key** 功能开关关闭，所有种类的令牌都会被拒绝（**401**）；会话和主账号 Basic 不受影响。**MCP 需要 MCP 与 API Key 两个开关同时开启**，否则 `/mcp` 对所有人返回 **404**。见 [deploy.zh-CN.md](./deploy.zh-CN.md#功能开关)。

**限流**：登录和通行密钥尝试（每个 IP 每分钟 10 次，超出返回 **429** 并带 `Retry-After`）、分享提取码猜测、文件收集上传、站点密码都在边缘限流。

**错误**：每个 `/api/*` 错误都有稳定的 `code`（`shared/api/errors.ts`）。请求带 `Accept: application/json` 时返回 `{"error":{"code","message"}}`；其他客户端拿到的是 `text/plain` 的消息（保留旧版的响应体，其中一部分是中文）。两种格式下状态码一致。内部 `_$flaredrive$/` 路径一律返回 **400**。递归操作（移动、复制、删除、移入回收站一整棵树）遇到超过 3000 个对象的树，会在改动任何东西之前返回 **400** `too_many_objects`，需要分批处理。

## 端点速查

| 端点 | 鉴权 | 作用 |
| --- | --- | --- |
| `GET /api/health` | 无 | `{ "ok": true }` |
| `POST /api/auth/login` | 无（限流） | `{username,password}` → 会话 Cookie。**401** `invalid_credentials`，**403** `not_configured`（secret 未设置），**429** |
| `POST /api/auth/logout`、`GET /api/auth/me` | 会话 / 拥有者 | 退出登录；我是谁（`via` 为 `"session"` 或 `"basic"`） |
| `GET /api/auth/sessions`、`DELETE /api/auth/sessions/:id`、`DELETE /api/auth/sessions` | 拥有者 | 列出会话、吊销一个（204 / 404）、吊销除当前外的全部（`{revoked}`） |
| `POST /api/auth/passkeys/register/{options,verify}` | 拥有者会话 | 注册通行密钥（Basic 和令牌返回 **403** `session_required`） |
| `POST /api/auth/passkeys/login/{options,verify}` | 无（限流） | 通行密钥登录；`verify` 的响应与 `/api/auth/login` 相同 |
| `GET /api/auth/passkeys`、`PATCH`/`DELETE /api/auth/passkeys/:id` | 拥有者 | 列出、重命名 `{name}`、删除 |
| `GET /api/keys`、`POST /api/keys`、`DELETE /api/keys?id=` | 拥有者 | 管理访问令牌。`POST` 接受 `{name, expiresInHours?, scopes?, readOnly?, root?, kind?, key?}`，返回摘要和仅此一次的明文 `key` |
| `GET /api/config`、`PATCH /api/config` | 拥有者（令牌：401 / 403） | 功能开关，外加 `username`、`publicRead`、`sitesHost` 和 `trashRetentionDays`（v2；负数表示永不清理）。`PUT` 是 `PATCH` 的别名 |
| `GET /api/setup` | 拥有者 | 部署后检查（见 [deploy.zh-CN.md](./deploy.zh-CN.md#部署后检查setup)） |
| `GET /api/usage[?refresh=1]` | 拥有者 | v2：`{objects, bytes, internalObjects, internalBytes, updatedAt}`，缓存一小时 |
| `GET /api/list` | 拥有者、`api` | 文件夹列表：`path`、`limit` 1-1000 + `cursor`；`media=1`（v2）会为照片索引里已有的文件附上 `media: {w,h,taken?}`。v2 的条目还带 `contentType`、`thumbnail`、`mtime` |
| `GET /api/stat`、`GET /api/download` | 拥有者、`api` | 元数据；文件内容（`Range` → 206） |
| `GET /api/file-link?path=` | 拥有者 | v2.1：返回 `{url, expiresAt}`，即单个文件的只读链接（`/webdav/{key}?exp=…&sig=…`），一到两小时内无需凭据即可访问，支持 `Range`。给无法携带凭据的播放器用（浏览器扩展里的视频、音频和 PDF 就靠它边下边播）。只能对这一个文件 `GET`/`HEAD`；链接被改动或已过期返回 **403** `link_invalid`；修改 `WEBDAV_PASSWORD` 会让所有链接失效 |
| `POST /api/mkdir`、`/api/rename`、`/api/copy`、`/api/backup`；`DELETE /api/delete` | 拥有者、可写的 `api` | 见下文 |
| `GET /api/search?q=&limit=&cursor=&prefix=&match=` | 拥有者、`api` | `match`：不填（匹配完整 key 的子串）、`name`（文件名完全相等）、`filename`（文件名子串）。每页恰好 `limit` 条（1-500），`hasMore` 为真时用 `nextCursor` 翻页 |
| `POST /api/counts {paths}` | 拥有者 | 每个文件夹的直接子项数量 |
| `GET /api/archive?path=`、`POST /api/archive {keys, base?}` | 拥有者、`api` | zip 流（必要时 ZIP64，带精确的 `Content-Length`，最多 8000 个条目，超出返回 **400** `too_many_objects`） |
| `POST`/`PUT`/`DELETE /api/upload` | 拥有者、可写的 `api` | 单次和分片上传；请求头 `X-File-Mtime`（毫秒）会保存文件原始修改时间 |
| `GET`/`POST`/`DELETE /api/trash`（`POST ?action=restore`） | 拥有者、`api`（写操作需可写） | 条目是 `{trashKey, originalKey, name, deletedAt, size, isDir?, pending?}`。`isDir` 表示被删的是文件夹；`pending` 为真表示移动还在进行（仍可还原） |
| `GET`/`POST`/`DELETE /api/shares` | 拥有者、`api` | 分享链接 |
| `GET`/`POST`/`PATCH`/`DELETE /api/collects` | 拥有者、`api` | 文件收集链接 |
| `GET`/`POST`/`DELETE /api/images`、`GET /api/images/{id}/raw` | 拥有者、`api` | 图床；`/raw`（v2）把图片字节提供给拥有者的图库，没设 `SITES_HOST` 也能用。图床开关关闭时全部返回 **404** |
| `GET`/`POST`/`DELETE /api/sites` | 拥有者、`api` | 站点，见 [sites.zh-CN.md](./sites.zh-CN.md) |
| `GET /api/thumbs/:etag/:size` | 拥有者、`api` | v2 缩略图（`size` 为 `grid` 或 `view`）；支持 `304`，未生成时 **404** |
| `PUT /api/thumbs/:etag/:size` | 拥有者、可写的 `api` | 存入浏览器生成的缩略图（`X-Thumb-Width`、`X-Thumb-Height`；令牌还要带 `X-Source-Key`）→ 204 |
| `POST /api/thumbs/generate {key, etag?}` | 拥有者、可写的 `api` | v2：用 Cloudflare Images 在服务器上生成两种尺寸。**404** 文件不存在，**409** `stale_source`，**413** `too_large`（超过 20 MiB），**415** `unsupported_media`，**422** `thumb_failed`，**503** `thumbs_unavailable`（没有绑定，或本月免费额度用完）。任何错误都表示「请改在浏览器里生成」 |
| `GET /api/photos?prefix=&cursor=&limit=` | 拥有者、`api` | v2：`prefix` 下（默认整个网盘或令牌的 root）所有图片和视频，并合并照片索引。`limit`（1-1000，默认 500）统计的是**扫描**的对象数，所以一页可能不足这么多条；一直沿 `nextCursor` 翻页直到它消失 |
| `POST /api/photos/meta {dir, entries}` | 拥有者、可写的 `api` | v2：合并照片元数据（最多 1000 条）→ `{updated}` |
| `POST /mcp` | 拥有者、`mcp` | 见 [MCP](#mcp) |

公开（无需鉴权）：`/share/{token}`、`/collect/{token}`、`https://<SITES_HOST>/{slug}/…`、`https://<SITES_HOST>/i/{id}`。

### 上传

默认 `POST /api/upload` 遇到重名会自动改名（`name (2).ext`）。加上 `?overwrite=1`（或 `true`）则按相同路径 + 文件名覆盖写入。

```bash
# multipart
curl -X POST "https://<your-domain.com>/api/upload?path=folder/" \
  -H "Authorization: Bearer <apiKey>" \
  -F "file=@photo.jpg"

# also accepts X-Api-Key, or a raw body with X-File-Name
curl -X POST "https://<your-domain.com>/api/upload?path=docs/" \
  -H "X-Api-Key: <apiKey>" \
  -H "X-File-Name: notes.txt" \
  --data-binary @notes.txt

# overwrite upload
curl -X POST "https://<your-domain.com>/api/upload?path=folder/&overwrite=1" \
  -H "Authorization: Bearer <apiKey>" \
  -F "file=@photo.jpg"
```

单次请求上传必须小于 100 MB（否则 **HTTP 413**）；不带 `Content-Length` 的原始请求体也能接收，`X-File-Mtime: <毫秒时间戳>` 会保存文件的原始修改时间，父文件夹会自动创建。更大的文件用分片 API（除最后一片外每片至少 5 MiB，最多 10,000 片；网页端用 50 MiB 一片）：

```bash
# 1) create
curl -X POST "https://<your-domain.com>/api/upload?uploads&path=folder/big.bin" \
  -H "Authorization: Bearer <apiKey>"
# → 201 { key, uploadId }

# 2) upload each part (≤100MB per request, partNumber 1..10000)
curl -X PUT "https://<your-domain.com>/api/upload?path=folder/big.bin&uploadId=<id>&partNumber=1" \
  -H "Authorization: Bearer <apiKey>" \
  --data-binary @part1.bin
# → 200 { partNumber, etag }

# 3) complete with the collected parts (order matters)
curl -X POST "https://<your-domain.com>/api/upload?path=folder/big.bin&uploadId=<id>" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -d '{"parts":[{"partNumber":1,"etag":"..."},{"partNumber":2,"etag":"..."}]}'

# abort an unfinished upload
curl -X DELETE "https://<your-domain.com>/api/upload?path=folder/big.bin&uploadId=<id>" \
  -H "Authorization: Bearer <apiKey>"
```

### 列出、下载、创建目录

同一把密钥可以列出文件夹并逐个下载文件。单文件仍用 `/api/download`。要把目录打成 zip **且不**创建公开分享链接，用已鉴权的 `/api/archive`（或 MCP `zip` 工具）。需要外链时目录分享照旧可用。

```bash
# Depth-1 list (empty path = root). Does not recurse.
curl "https://<your-domain.com>/api/list?path=folder/" \
  -H "Authorization: Bearer <apiKey>"

# download each item where isDir is false
curl -L "https://<your-domain.com>/api/download?path=folder/notes.txt" \
  -H "Authorization: Bearer <apiKey>" \
  -o notes.txt

# also accepts X-Api-Key
curl -L "https://<your-domain.com>/api/download?path=folder/notes.txt" \
  -H "X-Api-Key: <apiKey>" \
  -o notes.txt

# 把目录（或单文件）打成 zip 流式下载；无公开分享链接
curl -L "https://<your-domain.com>/api/archive?path=folder/" \
  -H "Authorization: Bearer <apiKey>" \
  -o folder.zip

# 多选打包（与网页多选下载同一 body）
curl -X POST "https://<your-domain.com>/api/archive" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -d '{"keys":["folder/a.txt","folder/sub/"]}' \
  -o archive.zip
```

`GET /api/list` 只返回当前文件夹的 `{ items: [{ key, name, size, isDir, uploaded, etag }] }`。文件始终包含数值 `size`、ISO `uploaded`（以及别名 `updated`）和 R2 `etag`。v2 另有可选字段 `contentType`、`thumbnail`（v1 摘要）、`mtime`（逻辑修改时间），带 `media=1` 时还有 `media: { w, h, taken? }`。前缀分隔出来的文件夹为 `isDir: true`、`size: 0`、`uploaded: null`（未知；不会伪造 mtime）。嵌套目录：再用该项的 `key` 调用一次 `/api/list`。若 `path` 指向文件，列表接口返回 **400** 并提示改用 `/api/download`。目录不存在：**404**。密钥无效或过期：**401**。大目录可加 `limit=1..1000`（以及上一页返回的 `cursor`）做分页，不带 `limit` 则一次返回整个文件夹 —— 还有下一页时响应会带 `nextCursor`。

`GET /api/download` 的 `path` 是对象 key。**HTTP 200** 会流式返回文件（`Content-Type` 来自 R2，否则为 `application/octet-stream`，`Content-Disposition: attachment`）。`path` 缺失/为空，或指向目录/前缀文件夹，返回 **400**；对象不存在 **404**；密钥无效或过期 **401**。内部 `_$flaredrive$/` 路径会被拒绝。

`GET /api/archive?path=` 把单个目录或文件打成 zip，凭据与其它开放接口相同。**HTTP 200** 流式返回 `application/zip`。目录键会剥掉文件夹前缀（与目录分享一致）。缺 path **400**；路径不存在 **404**；密钥无效或过期 **401**。内部 `_$flaredrive$/` 路径会被拒绝。`POST /api/archive` 传 `{ "keys": [...] }` 可多选打包（网页多选下载）；鉴权与内部路径规则相同。可选 `"base": "folder/"`（选中项所在文件夹）：条目路径改为相对该文件夹，zip 名为 `<文件夹名>.zip`；不传则保持完整路径、名为 `archive.zip`。zip 条目标记为 Unix 来源并使用 UTF-8 文件名（bit 11），Linux `unzip` 可正确显示中文名。条目时间为各对象的上传时间，以 Info-ZIP 扩展时间戳（`0x5455`，UTC）写入，`unzip` / `zipinfo` / 7-Zip / macOS 会按本地时区显示；旧式 DOS 时间字段按 UTC 写入（不识别 `0x5455` 的工具，如 Windows 资源管理器，会显示 UTC 时间）。

脚本创建文件夹（父目录会自动创建）：

```bash
# JSON body or ?path= both work. 201 created / 200 already exists / 409 same-name file
curl -X POST "https://<your-domain.com>/api/mkdir" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -d '{"path":"folder/sub"}'
```

### 备份、重命名、删除

```bash
# conflict backup: rename remote to name.conflict-YYYYMMDDTHHMMSS.ext (UTC)
curl -X POST "https://<your-domain.com>/api/backup?path=folder/notes.txt" \
  -H "Authorization: Bearer <apiKey>"

# rename (409 if `to` exists unless overwrite=1; directories move recursively, no overwrite)
curl -X POST "https://<your-domain.com>/api/rename" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -d '{"from":"folder/old.txt","to":"folder/new.txt"}'

# delete a file only
curl -X DELETE "https://<your-domain.com>/api/delete?path=folder/notes.txt" \
  -H "Authorization: Bearer <apiKey>"

# soft delete (goes to the recycle bin, restorable; works for directories too)
curl -X DELETE "https://<your-domain.com>/api/delete?path=folder/notes.txt&soft=1" \
  -H "Authorization: Bearer <apiKey>"

# delete a whole directory recursively (≤3000 objects per call)
curl -X DELETE "https://<your-domain.com>/api/delete?path=folder/sub" \
  -H "Authorization: Bearer <apiKey>"
```

`/api/rename` 和 `/api/delete` 也支持目录 —— 重命名会移动整棵子树，删除会递归移除（默认硬删除，除非带 `soft=1`）。对目录调用 `/api/backup` 会把整棵子树重命名为 `name.conflict-<UTCstamp>`。单次操作覆盖超过 3000 个对象会返回 **400**，需要分批处理。

### 分享

`POST /api/shares` 也接受文件夹 key，带不带尾斜杠均可（`"文件夹"` 与 `"文件夹/"` 指向同一目标，与 `/api/archive` 一致）。与文件分享一致，直接打开链接显示落地页（标注「文件夹（zip 下载）」）；点页面上的下载按钮，或直接请求 `GET /share/<token>?download=1`，会把整棵子树以 zip 流式下载（以该文件夹为根；提取码和过期时间照常生效）。分享管理（GET/POST/DELETE /api/shares）接受拥有者（会话或 Basic）和带 `api` scope 的令牌；带 `root` 的令牌只能查看、创建、吊销自己范围内的分享。`GET /api/shares` 里每个文件分享还带 `target`：即 `GET /api/stat` 对该文件的描述，文件已不存在时为 `null`（文件夹分享没有 `target`），列分享的客户端因此不必再逐个请求。

`GET /share/<token>`（无需鉴权）默认返回**服务端渲染的落地页**（`prefers-color-scheme` 亮暗双套，语言跟随 `Accept-Language`）：文件名、类型、大小、分享时间；图片/音视频/PDF 以及非 plain 的 `text/*` 用零脚本预览（`<img>` / `<video>` / `<audio>` / `<iframe>`）；**`text/plain` 改为等宽 `<pre>` 预览 + 一键复制**（截断上限约 512 KiB，完整内容请 `?download=1`），下载按钮仍指向 `?download=1`。网页「文本快传」即：写入 `.txt` 再 `POST /api/shares`，不新增接口。同一 URL 上的查询参数：

- `?download=1` —— 原始字节 + `Content-Disposition: attachment`（ASCII `filename=` 回退 + UTF-8 `filename*`，`curl -OJ` 按文件名保存而不是 token；文件夹名为 `<文件夹名>.zip`）。**以前直接从分享链接下载的脚本必须改用这个参数** —— 文件和文件夹都一样（文件夹返回 `application/zip`；文件夹没有预览，`?raw=1` 同样返回 zip）。
- `?raw=1` —— 原始字节内联返回（`Content-Disposition: inline`），仅对可预览类型（图片/音视频/PDF/文本）；其他类型仍是附件下载。响应保留既有安全加固 —— `Content-Security-Policy: sandbox`、`X-Content-Type-Options: nosniff` —— 并支持 `Range`（视频拖动/断点续传）。

提取码门禁不变，对落地页与两个参数同样生效：旧式 `?code=` 查询参数继续可用，表单 POST 成功后种下 Path 限定的 `HttpOnly` cookie，落地页上渲染的链接会继承 `?code=`，旧式链接的预览同样能过门禁。过期 → **410**，撤销/不存在 → **404**，提取码错误 → **403** 表单。

### 文件收集链接（匿名上传）

文件收集链接让拿到链接的任何人往**一个文件夹**上传文件，但看不到、列不出、也下载不了里面的任何东西。它是独立的只写令牌：记录在 `_$flaredrive$/collects/<token>.json`（分享在 `_$flaredrive$/shares/`），收集令牌在 `/share/…` 上无效，分享令牌在 `/collect/…` 上也无效。

管理端（拥有者或 `api` 令牌，与分享相同）：

```bash
# 创建（文件夹须存在，且不在 sites/ 或内部目录下；文件夹路径 ≤ 774 字节 UTF-8）。有效期默认且最长 168 小时（7 天）
curl -X POST "https://<your-domain.com>/api/collects" \
  -H "Authorization: Bearer <apiKey>" -H "Content-Type: application/json" \
  -d '{"folder":"inbox/作业","expiresInHours":72,"note":"请上传本周作业"}'
# → 201 { token, url: "https://<your-domain.com>/collect/<token>", status, usage, limits, ... }

curl "https://<your-domain.com>/api/collects" -H "Authorization: Bearer <apiKey>"             # 列表
curl -X PATCH "https://<your-domain.com>/api/collects?token=<token>" \
  -H "Authorization: Bearer <apiKey>" -H "Content-Type: application/json" -d '{"disabled":true}'  # 停用（不可恢复）
curl -X DELETE "https://<your-domain.com>/api/collects?token=<token>" -H "Authorization: Bearer <apiKey>"  # 删除链接（已收到的文件保留）
```

停用或删除链接会中止它所有进行中的上传。

匿名端（无需登录，令牌即凭据）：`GET /collect/<token>` 返回上传页（只有一段负责分块的内联脚本，CSP nonce 放行）。页面调用：

| 端点 | 请求体 | 说明 |
| --- | --- | --- |
| `POST /collect/<token>/create` | `{ name, size, type }` | → `{ uploadId, partSize: 10485760, partCount }`。检查过期/停用、单文件 100 MiB、每链接 200 个文件与 2 GiB（含进行中的上传）、同时进行 ≤10 个（约 1 小时没有新分块、或开始超过 24 小时的上传不再占名额，并会被中止）、目标文件夹仍存在。 |
| `PUT /collect/<token>/part?uploadId=&partNumber=` | 原始字节 | 必须带 `Content-Length`（411）；超过 10 MiB → 413；除最后一块外每块必须正好 10 MiB，最后一块正好是余数。`uploadId` 必须由**本令牌**创建，否则 404。 |
| `POST /collect/<token>/complete` | `{ uploadId, parts }` | 按实际大小再查一次限额，然后以服务端选定的文件名直接存进目标文件夹。→ `{ ok, size, remainingFiles, remainingBytes }`（**不**返回最终文件名）。 |
| `POST /collect/<token>/abort` | `{ uploadId }` | → 204。过期/停用后也允许。 |

错误统一为 `{ "error": "<code>" }`（`not_found` 404，`expired`/`disabled`/`folder_gone` 410，`file_too_large`/`too_many_files`/`quota_exceeded`/`part_too_large` 413，`too_many_pending` 429，`busy` 503 …）。文件名会清洗（只取最后一段路径，去掉控制/双向/不可见字符和开头的点，`%XX` 转义与 Windows 保留字符替换成 `_`，最长 180 个字符 / 240 字节 UTF-8），且永不覆盖：`a.txt` → `a-2.txt` → `a-3.txt`。不在被动类型白名单（图片、音视频、PDF、纯文本、压缩包、Office）里的内容类型一律存成 `application/octet-stream`。

### 复制、stat、搜索

`POST /api/copy` 复制文件（to 已存在则 409，除非 overwrite=1；不支持目录）。`GET /api/stat?path=` 返回 kind / size / etag / uploaded / contentType。`GET /api/search?q=` 按文件名子串搜索（cursor 分页）。`GET /api/download` 会发 Accept-Ranges: bytes，并响应单个 Range 为 206。

### 静态站点 API

GET / POST / DELETE /api/sites 列站、切 SPA、删站。拥有者或 `api` 令牌均可。详见 [sites.zh-CN.md](./sites.zh-CN.md)。

### 功能开关与图床

```bash
# 仅拥有者
curl "https://<your-domain.com>/api/config" \
  -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD"

# PATCH 仅拥有者 —— 令牌会被拒绝（403）
curl -X PATCH "https://<your-domain.com>/api/config" \
  -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD" \
  -H "Content-Type: application/json" \
  -d '{"webdav":false,"imageHost":true}'
```

图床（拥有者或 `api` 令牌，与 `/api/sites` 相同；公开字节在 `SITES_HOST` 上，不在网盘源）：

```bash
# 列表
curl "https://<your-domain.com>/api/images" -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD"

# 上传（原始 body + X-File-Name，或 multipart 字段 file）
curl -X POST "https://<your-domain.com>/api/images" \
  -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD" \
  -H "X-File-Name: shot.png" \
  --data-binary @shot.png

# 删除
curl -X DELETE "https://<your-domain.com>/api/images?id=<id>" \
  -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD"
```

公开地址：`https://<SITES_HOST>/i/{id}`。SVG 响应带 `Content-Disposition: attachment` 与 `X-Content-Type-Options: nosniff`。

Markdown 编辑器：设置页 **图床客户端** 可导出 ShareX `.sxcu` 与 Typora 一行 curl（占位符 `YOUR_API_KEY`）。PicGo / PicList：[`picgo-plugin-davflare`](../picgo-plugin-davflare/)。见 [sites.zh-CN.md](./sites.zh-CN.md#10-分钟把-r2-变成-markdown-图床)。

### 会话、令牌、回收站、照片

```bash
# 在脚本里登录并保存 Cookie（网页端做的是同一件事）
curl -c jar.txt -X POST "https://<your-domain.com>/api/auth/login" \
  -H "Content-Type: application/json" -H "Origin: https://<your-domain.com>" \
  -d '{"username":"…","password":"…"}'

# 创建一个只读、限定一个文件夹、30 天有效的 WebDAV 设备密码（仅拥有者）
curl -X POST "https://<your-domain.com>/api/keys" -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD" \
  -H "Content-Type: application/json" \
  -d '{"name":"我的手机","kind":"device","readOnly":true,"root":"photos","expiresInHours":720}'
# → { id, name, scopes: ["webdav"], readOnly: true, root: "photos", key: "fd_…" }   （key 只显示一次）

# 回收站
curl "https://<your-domain.com>/api/trash" -H "Authorization: Bearer <apiKey>"
curl -X POST "https://<your-domain.com>/api/trash?action=restore" -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" -d '{"trashKeys":["<trashKey>"]}'
# → [{ trashKey, status: "restored" | "conflict" | "error", message? }]
curl -X DELETE "https://<your-domain.com>/api/trash" -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" -d '{"all":true}'      # 清空回收站 → 204

# 某个文件夹下的所有照片和视频，按 key 顺序；沿 nextCursor 翻页
curl "https://<your-domain.com>/api/photos?prefix=photos&limit=500" -H "Authorization: Bearer <apiKey>"

# 在服务器上生成缩略图（Cloudflare Images）；任何错误都表示改在浏览器里生成
curl -X POST "https://<your-domain.com>/api/thumbs/generate" -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" -d '{"key":"photos/a.jpg","etag":"<不带引号的 etag>"}'
```

回收站保留期是 `GET /api/config` 返回的 `trashRetentionDays`（部署变量 `TRASH_RETENTION_DAYS`）。过期条目会在列出回收站时清理，每日定时任务也会清理。

### MCP

`POST /mcp` 是 Streamable HTTP 的 MCP 端点，直接返回纯 JSON（没有 SSE，没有会话）。25 个工具调用的服务和开放接口是同一套。

**鉴权。** 以下任一种：带 `mcp` scope 的令牌（`Authorization: Bearer <apiKey>` 或 `X-Api-Key`）；HTTP Basic（主账号，或把令牌当密码）；拥有者的会话 Cookie（`/playground` 就是这么登录的，需要带同源 `Origin`）。没有凭据或令牌无效：**401**。令牌没有 `mcp` scope：**403**。MCP 或 API Key 开关关闭：**404**。

**传输。**

- 一条 JSON-RPC 2.0 消息，或一个**批量**请求（数组，最多 50 条，按顺序应答）。请求体里只有通知或响应时返回 **202**、无响应体。
- 方法：`initialize`、`ping`、`tools/list`、`tools/call`；通知会被接收并忽略。`tools/call` 的 `arguments` 是对象（也容忍 JSON 字符串）。
- 协议版本：`2025-11-25`、`2025-06-18`、`2025-03-26`、`2024-11-05`。`initialize` 在客户端请求的版本受支持时原样返回，否则返回最新版。`2025-06-18` 及更新版本的客户端会在 `MCP-Protocol-Version` 请求头里带上协商好的版本；如果是本服务不支持的版本，返回 **400** 和 JSON-RPC 错误（`-32600`，`data.supported` 列出支持的版本）。不带这个头没关系（旧客户端），`initialize` 也不校验，因为版本正是在那里协商的。
- 请求体超过 40 MiB 返回 **413**（带 JSON-RPC 错误）。`OPTIONS` 返回 204 和宽松的 CORS；其他方法返回 405。

**结果。** 每个结果是一个文本块，内容就是开放接口返回的同一份 JSON。失败时 `isError: true` 并带文本消息。发送 `MCP-Protocol-Version: 2025-06-18` 或更新版本的客户端还会收到 `structuredContent`（解析后的对象，JSON 不超过 1 MiB 时提供）。

**工具**（`tools/list` 为每个工具给出 `title`、入参 schema 和 `annotations`：`readOnlyHint`、`destructiveHint`、`idempotentHint`、`openWorldHint`；会把内容公开的 `share_create`、`publish_site`、`image_upload` 标记为 open-world）：

| 分组 | 工具 |
| --- | --- |
| 文件 | `list`、`stat`、`search`、`mkdir`、`upload`、`download`、`zip`、`move`、`copy`、`delete` |
| 分享与回收站 | `share_create`、`share_list`、`share_revoke`、`trash_list`、`trash_restore`、`trash_empty` |
| 站点与图床 | `sites_list`、`sites_config`、`sites_delete`、`publish_site`、`image_upload`、`image_list`、`image_delete` |
| Agent | `pull`、`push` |

值得了解的行为：

- **大小。** `upload` 的 `content` 可以是 `utf8` 文本或 `base64`。1 MiB 以内是普通上传（`overwrite: true` 覆盖，否则重名文件变成 `name (2).ext`）；超过 1 MiB 自动改用分片上传，并且总是覆盖。单次上限 25 MB。`download` 和 `zip` 在 1 MiB 以内一次返回；超过后传 `part=1,2,…`（可选 `partSize`）分页取 base64 片段；`zip` 上限 25 MB。
- **上传的内容类型**按文件名扩展名推断（文本类型加 `charset=utf-8`），不认识的扩展名用 `application/octet-stream`。
- **`delete`** 默认移入回收站，`hard: true` 才永久删除。用 `trash_list` / `trash_restore` 撤销；`trash_empty` 永久清空。
- **`publish_site {slug, source}`**（v2）把网盘文件夹发布成普通静态站点，语义与 `POST /api/sites {slug, source}` 相同：复制文件夹里的文件，**删除该 slug 上次发布写入、但这次源文件夹里已经没有的文件**，移除生成型站点的清单（相册、公开目录、文档站、播客、下载页、书架会变成普通站点），保留单页应用 / 密码 / 自定义主机名设置，返回 `{slug, source, copied, files: [{from, to}], sitesHost}`。静态站点开关关闭时拒绝发布。
- **`pull` / `push`** 操作 `agents/` 目录树（见 [agents.zh-CN.md](./agents.zh-CN.md)）。`pull` 一次最多内联 **8 MiB**；超过 1 MiB 的文件只带第一页，放不下的文件只列出并附 `note`（用 `download` 读取）。`push` 会先校验所有文件（路径、内容、`mcp.json` 占位符、总计 25 MB），**全部通过后才开始写入**。
- **只读令牌**在 `tools/list` 里只能看到读取类工具（`readOnlyHint: true` 的那些）；仍去调用写入类工具时，会在改动前得到工具错误（"This token is read-only"）。**带 `root` 的令牌**看不到范围之外的内容：读取返回 not-found，列表里没有其他文件夹（对范围外的回收站条目调用 `trash_restore` 会和不存在的条目一样回答"回收站项目不存在"），写入被拒绝；图床类工具对它不可用。
- 图床开关关闭时，`image_*` 返回工具错误。

```bash
# initialize
curl -X POST "https://<your-domain.com>/mcp" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{}}}'

# tools/list 加一次调用，作为一个批量请求
curl -X POST "https://<your-domain.com>/mcp" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -d '[{"jsonrpc":"2.0","id":2,"method":"tools/list"},
       {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list","arguments":{"path":""}}}]'
```

Cursor（`mcp.json`；用环境变量占位符，不要写明文密钥）：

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

「设置 → 集成 → **AI 助手**」可以为 Cursor、Claude Desktop（Claude Desktop 只能运行本地进程，所以用 `mcp-remote` 桥接）和 Claude Code（`claude mcp add-json`）导出这份配置。

### 对话里发限时分享

1. 让助手对某个文件或文件夹路径调用 `share_create`，传 `expiresInHours=24`（可选 `extractCode`）。
2. 转发返回的分享 `url`（路径 `/share/{token}`）：它会打开带下载按钮的落地页；想直接下载（如 `curl -OJ`）就追加 `?download=1`（文件夹会得到 zip）。
3. 用 `share_list` / `share_revoke`（传 `token`）管理。

### 对话里把某目录打成 zip 拉回本地

1. 让助手对文件夹路径调用 `zip`（不用 `share_create`，也不产生公开链接）。
2. 小压缩包（1 MiB 以内）以 base64 直接返回：解码后存成 `.zip`。
3. 更大的：传 `part=1`、`part=2`……（可选 `partSize`），把 base64 片段拼起来；或者用令牌 `curl` `GET /api/archive?path=`。

### 对话里误删再捞回来

1. 通过 `delete`（默认）删除的文件在回收站里。
2. 调 `trash_list` 看 `trashKey` / `originalKey`。
3. 用该 `trashKey` 调 `trash_restore` 放回去。
4. 或者 `trash_empty` 永久清空回收站。

### 在浏览器里试 MCP

打开 `/playground`（以拥有者身份登录时直接用你的会话——在浏览器扩展的网盘视图里用扩展保存的账号密码；也可以粘贴一枚访问令牌），点 **列出工具**，再试一个只读工具如 `list`，两项都成功后复制 Cursor 的 `mcp.json`。试玩台是网页端的一个页面，没有单独的接口。

1. 在「设置 → 功能」保持 **API Key**、**MCP**、**静态站点** 开启，并在「设置 → 访问令牌」创建一枚带 MCP 权限的令牌。
2. 把上面的配置粘进 Cursor 的 `mcp.json`，或用「设置 → 集成 → AI 助手」。
3. 打开本仓库的 [`agents/examples/hello-site/`](../agents/examples/hello-site/)，让助手照 `SKILL.md` 做（只用 `publish_site` 和可选的 `image_upload`）。
4. 完成后得到 `https://<SITES_HOST>/hello/`。

### Agent 目录

skills / rules / MCP 片段：`agents/{global|{agent}|{agent}/{project}}/{skills|rules|mcp}/`。v2 的 `pull` / `push` 会走这棵树（也可用网页端）。合并：project 覆盖 agent 覆盖 global。`mcp.json` 不要明文密钥。完整约定：[agents.zh-CN.md](./agents.zh-CN.md)。

### 双向同步示例

以本地为准；冲突时先备份远端。凭据与上传相同。WebDAV 协议不变。

1. 用 `GET /api/list` 列出，比较本地 mtime/size/etag 与远端 `uploaded` / `size` / `etag`。
2. 仅本地新增/变更 → `POST /api/upload?overwrite=1`。
3. 仅远端新增/变更 → `GET /api/download`。
4. 两边都变 → `POST /api/backup?path=remoteKey`，再把本地内容覆盖上传到原文件名。
5. 可选的本地删除：`DELETE /api/delete`（除非客户端维护同步库，否则跳过）。远端多出来的文件：下载下来。
