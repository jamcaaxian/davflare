# 部署

[English](deploy.md) | [中文](deploy.zh-CN.md)

← [README](../README.zh-CN.md)

Davflare v2 是**一个带 Static Assets 的 Cloudflare Worker**：同一个 Worker 提供网页端、`/api`、`/webdav`、`/mcp`、`/share`、`/collect`，以及站点 / 图床域名。元数据都在你的 R2 存储桶里，不需要再准备别的资源。

## 前提

- Cloudflare 账号开通 Workers **付费**套餐（代码按付费额度设计：单次请求 30 秒 CPU、1 万次子请求），并开通 R2。
- Node.js 22.12+，以及本仓库（`git clone https://github.com/jamcaaxian/davflare.git`）。
- 先 `npx wrangler login`（CI 里用 `CLOUDFLARE_API_TOKEN`）。

## 从零部署

1. 安装依赖并创建存储桶（已有存储桶就跳过第二条）：

   ```bash
   npm ci
   npx wrangler r2 bucket create <你的存储桶>
   ```

2. 编辑 `wrangler.jsonc`：
   - `r2_buckets[0].bucket_name`：你的存储桶（绑定名保持 `BUCKET`）。
   - `routes`：把示例自定义域名换成你的；不想用自定义域名就删掉整个 `routes`，只用 `<name>.<账号>.workers.dev`。不想要 `workers.dev` 地址就把 `workers_dev` 设成 `false`。
   - `name`：Worker 名称（默认 `davflare`）。

3. 用 secret 设置主账号（不要写进 `wrangler.jsonc`）：

   ```bash
   npx wrangler secret put WEBDAV_USERNAME
   npx wrangler secret put WEBDAV_PASSWORD
   ```

   它们既是网页登录，也是 WebDAV 的 Basic 凭据。请用足够长的随机密码，低于 12 位 `/setup` 会提醒。

4. 部署：

   ```bash
   npm run deploy      # 即 npm run build && wrangler deploy
   ```

   `wrangler deploy` 会按 `routes` 创建自定义域名（域名所在 zone 必须在同一 Cloudflare 账号下），并创建每日定时任务。

5. 打开地址并登录，再访问 `/setup`（设置 → 存储与关于 → 运行检查 也能进），把红色项修好。

也可以用 Cloudflare 的 Git 集成（Workers Builds）：构建命令 `npm run build`，部署命令 `npx wrangler deploy`，secret 和变量在控制台里设置。

## `wrangler.jsonc` 里配了什么

| 配置 | 作用 |
| --- | --- |
| `assets`（`ASSETS`、`run_worker_first`、单页应用回退） | 网页端。Worker 先看到所有请求，再按域名和路径分发。 |
| `r2_buckets` → `BUCKET` | 网盘存储桶。 |
| `ratelimits` → `AUTH_LIMITER`（每分钟 10 次）、`PUBLIC_LIMITER`（每分钟 120 次） | 按客户端 IP 的边缘限流：登录和通行密钥尝试、分享提取码猜测、文件收集上传、站点密码。不需要在控制台另外配置。 |
| `images` → `IMAGES` | 服务器端缩略图（见下）。 |
| `triggers.crons`（`23 3 * * *`，UTC） | 每日维护：回收站保留期、过期会话、未完成的分片上传、收集暂存、孤立缩略图。 |
| `keep_vars: true` | 在控制台里设的变量部署后不会丢。 |
| `vars.WEBDAV_PUBLIC_READ` | 已在此文件里声明（`"0"`），要改请改这里，不要在控制台改。 |

## 变量与 secret

| 名称 | 类型 | 默认 | 含义 |
| --- | --- | --- | --- |
| `WEBDAV_USERNAME`、`WEBDAV_PASSWORD` | secret | 无（必填） | 主账号。任一为空则无法登录、也无法用主账号 Basic 鉴权（默认拒绝）。改密码：`wrangler secret put WEBDAV_PASSWORD`，再到「设置 → 登录与安全」让其他设备退出登录。 |
| `SITES_HOST` | 变量 | 未设置 | 提供已发布站点和图床的主机名（不带 `https://`）。必须与网盘域名不同，并且也要作为自定义域名绑到这个 Worker。 |
| `TRASH_RETENTION_DAYS` | 变量 | `30` | 回收站保留天数。负数表示永不清理，`0` 表示下一轮就清理。 |
| `WEBDAV_PUBLIC_READ` | 变量 | `0` | `1` 时允许匿名对 `/webdav` 做 `GET`、`HEAD`、`PROPFIND`、`OPTIONS`。 |

`SITES_HOST` 和 `TRASH_RETENTION_DAYS` 可以在控制台设置（Workers & Pages → 你的 Worker → 设置 → 变量和机密），也可以写进 `wrangler.jsonc` 的 `vars`。`SITES_HOST` 为空时静态托管保持关闭，见 [sites.zh-CN.md](./sites.zh-CN.md)。

## 服务器端缩略图（Images 绑定）

`images.binding = "IMAGES"` 让 Worker 自己生成照片缩略图（`POST /api/thumbs/generate`），浏览器不必为了画网格下载原图。Cloudflare Images 每月免费提供 5,000 次独立转换。额度用完、没有这个绑定、或文件不是 Images 能读的位图（视频、RAW、SVG、AVIF）时，请求会失败，由浏览器自己生成并上传缩略图，不会产生费用。想关掉服务器这条路，删掉 `images` 配置块即可。

## 从 Pages 版迁移

存储桶里的数据完全不用动：v2 读写同样的 key、令牌记录、分享、收集链接、站点和缩略图。要切的只是计算这一侧。

1. 拉取 v2，把 `wrangler.jsonc` 指向 Pages 项目用的**同一个存储桶**（`bucket_name`；存储桶不能改名）。旧的 `wrangler.toml` 用的是 `pages_build_output_dir`，默认桶名 `webdav`；实际是哪个桶，以 Pages 项目里 `BUCKET` 绑定的为准。
2. 用**同样的值**把账号重新设成 Worker 的 secret：`wrangler secret put WEBDAV_USERNAME` 和 `WEBDAV_PASSWORD`。Pages 的环境变量不会带到 Workers；`SITES_HOST`、`TRASH_RETENTION_DAYS`、`WEBDAV_PUBLIC_READ` 也照此重设。
3. 运行 `npm run deploy`，先用 `workers.dev` 地址（如果开着）验证。已有的 API 密钥继续可用，会被当作 `api` + `mcp` 令牌。
4. 迁域名。一个主机名同一时间只能挂在一个项目上：先在 Pages 项目里移除网盘的自定义域名，再让它出现在 `routes` 里部署（或在 Worker 的 设置 → 域和路由 里添加）。`SITES_HOST`、以及你在「站点」里给各个站点设的自定义主机名，也都这样重新挂到 Worker 上（v2 同样由 Worker 提供服务）。
5. 用 `/setup` 验证，满意后再删除 Pages 项目。

迁移后有变化的地方：

- 页面地址改成路径（`/files/…`、`/settings/access`）。旧的 `#/…` 和 `?p=` 链接会自动改写。
- 网页端用 HttpOnly 会话 Cookie 登录，浏览器里存的旧密码不再使用，需要重新登录。通行密钥是可选的（设置 → 登录与安全），并且绑定主机名，换域名后要重新注册。
- 原来用主账号 Basic 凭据的脚本照常可用。脚本和每台 WebDAV 设备建议改用访问令牌（设置 → 访问令牌）。
- 回收站除了打开时清理，还有每日定时任务清理（Pages 没有定时触发）。

## 本地开发

```bash
npm run dev          # Vite 开发服务器，Worker 跑在 workerd 里，R2 为本地模拟（.wrangler/state）
npm run preview      # 本地运行生产构建
npm test             # 单元与集成测试
npm run test:e2e     # 对本地 Worker 跑 API 契约套件（装了 litmus 则一并跑 WebDAV litmus）
```

新建 `.dev.vars`（已被 gitignore）写入 `WEBDAV_USERNAME=…` 和 `WEBDAV_PASSWORD=…`（可选 `SITES_HOST`）。删除 `.wrangler/state` 可重置本地数据。

## 功能开关

拥有者在「设置 → 功能」里开关五项能力，配置存在 R2 的 `_$flaredrive$/config.json`（部署后保留，不在 `wrangler.jsonc` 里）。默认全部**开启**。

| 开关 | 关闭后 |
| --- | --- |
| WebDAV | `/webdav` 对已登录的网页端之外的所有请求返回 404，外部客户端无法挂载。 |
| MCP | `POST /mcp` 返回 404（拥有者和试玩台也一样）。 |
| API Key | 所有访问令牌都会被拒绝（401），包括设备 WebDAV 密码和 MCP 令牌；网页端和主账号 Basic 凭据照常可用。**MCP 也会变成 404。** |
| 静态站点 | 隐藏站点页，`SITES_HOST` 上的 slug 站点返回 404，拒绝发布。不会删除 `sites/` 下的对象。 |
| 图床 | 隐藏图床界面，`SITES_HOST` 上的 `/i/*` 返回 404。不会删除已存图片。 |

站点和图床还需要 `SITES_HOST`。关闭开关不会删除任何已存文件。

## 部署后检查（`/setup`）

`/setup`（仅拥有者；对应 `GET /api/setup`）在 Worker 内部跑下面这些探测，每个失败项都带修复提示：

| 检查项 | 绿色表示 | 常见修复 |
| --- | --- | --- |
| R2 | 探测对象写入、读回、删除都正常 | `BUCKET` 绑定或桶名不对 |
| WebDAV | 通过 Worker 的 `PROPFIND` 返回 207 | WebDAV 开关关闭（显示为跳过） |
| 功能开关 | 列出被关闭的开关 | |
| `SITES_HOST` | 已设置、是合法主机名、且不同于网盘域名 | 未设置为警告；与网盘域名相同为红色 |
| MCP | 用短期探测令牌调用 `tools/list` 成功 | MCP 或 API Key 开关关闭 |
| 登录凭据 | 已设置 `WEBDAV_USERNAME` / `WEBDAV_PASSWORD` | 低于 12 位为警告 |
| HTTPS | 通过 HTTPS 访问 | 非本机的明文 HTTP 为红色 |
| 静态资源 | 网页端由 Worker 提供 | 运行 `npm run build` 后重新部署 |

所有适用项都为绿色时，页面会给出一段带 `<apiKey>` 占位符的 Cursor `mcp.json`。

## 常见问题

- **登录返回 403 `not_configured`**：两个 secret 没设置。设置后重新部署。
- **`wrangler deploy` 报自定义域名错误**：该主机名还挂在旧的 Pages 项目或别的 Worker 上，或者它的 zone 不在这个账号下。
- **能登录但 WebDAV 返回 401 或 404**：用户名或密码不对、WebDAV 开关关了，或者令牌没有 `webdav` scope。
- **上传在 100 MB 处失败**：大多数套餐下 Cloudflare 限制单次请求体 100 MB。网页端从 50 MB 起自动改用分片上传；WebDAV 的 PUT 达到 100 MB 会返回 413，大文件请用网页端或 `davflare-cli`。
- **缩略图出得很慢**：Images 免费额度用完了，由浏览器在生成（见上文）。
- **站点或 `/i/…` 链接 404**：没设 `SITES_HOST`、站点或图床开关关了，或者这个主机名没绑定到 Worker。
- **大陆无法访问 `*.workers.dev`**：请使用自定义域名。实测的线路和速度说明见 [refactor/status.md](refactor/status.md#speed-measured-2026-11-24)；访问你域名下的 `/cdn-cgi/trace` 可以看到由哪个机房提供服务。

另见 [webdav.zh-CN.md](./webdav.zh-CN.md)、[sites.zh-CN.md](./sites.zh-CN.md)、[API.zh-CN.md](./API.zh-CN.md)、[architecture.md](./architecture.md)。
