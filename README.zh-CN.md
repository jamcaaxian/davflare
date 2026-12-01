# Davflare

[English](README.md) | [中文](README.zh-CN.md)

[![部署到 Cloudflare Workers](https://img.shields.io/badge/Deploy%20to-Cloudflare%20Workers-F38020?logo=cloudflare&logoColor=white)](docs/deploy.zh-CN.md) · [部署说明](docs/deploy.zh-CN.md)

**Davflare** 是建在 **Cloudflare R2** 上的个人网盘，在 [jamcaaxian/davflare](https://github.com/jamcaaxian/davflare) 独立开发（Issue 和 PR 请提到这里）。一个 Worker 同时提供网页端（React 单页应用，由 Workers Static Assets 托管）、WebDAV、开放接口、MCP、分享与文件收集页面，以及静态站点和图床。所有元数据都存在你的 R2 存储桶里：不需要数据库，也不需要 KV。[R2 定价](https://developers.cloudflare.com/r2/platform/pricing/)

> **v2 是 Workers，不再是 Pages。** 用 `npm run deploy`（`wrangler deploy`）部署，需要 Workers **付费**套餐。它直接沿用已有的存储桶和同名变量，Pages 时代的实例可以零迁移切过来，见 [docs/deploy.zh-CN.md](docs/deploy.zh-CN.md#从-pages-版迁移)。

## 截图

| | |
| --- | --- |
| ![文件](docs/screenshots/files-light.webp) | ![照片文件夹（深色）](docs/screenshots/files-dark.webp) |
| ![照片时间线](docs/screenshots/photos-light.webp) | ![灯箱与底部缩略条](docs/screenshots/lightbox-dark.webp) |
| ![分享文件](docs/screenshots/share-light.webp) | ![上传与传输卡片](docs/screenshots/upload-light.webp) |

<p align="center">
  <img src="docs/screenshots/mobile-files-light.webp" alt="手机上的文件页" width="260">
  &nbsp;
  <img src="docs/screenshots/mobile-photos-dark.webp" alt="手机上的照片页（深色）" width="260">
</p>

截图中的文件是生成的演示数据。`scripts/screenshots.ts` 可以按当前界面截图（桌面和手机、浅色和深色），输出到 `test-results/screens/`。

## 功能

- **文件**：网格 / 列表 / 照片墙三种视图，文件夹、搜索、拖放、框选多选、键盘导航、⌘K 命令面板，分片上传（带进度坞），文件夹和多选打 zip 下载
- **照片时间线**：整个网盘的照片和视频放在一页，等高行布局，拍摄时间取自 EXIF；缩略图由服务器用 Cloudflare Images 生成（有免费额度，用完回落到浏览器生成）
- **灯箱**：缩放与滑动、底部缩略条、EXIF 面板，视频 / 音频播放（支持 Range），PDF，文本 / 代码编辑，Markdown，HEIC
- **分享**：限时或永久链接，可选提取码，文件夹 zip，二维码；图片 / 音视频 / PDF 零脚本预览，纯文本等宽预览并可一键复制
- **文件收集**：只写的上传链接，任何人都能把文件投进指定文件夹
- **图床**：上传或粘贴截图，得到公开链接 `https://<SITES_HOST>/i/{id}`，支持 PicGo / ShareX / Typora
- **文本快传**：文本变成 `.txt` 加分享链接，相当于自建 Pastebin
- **回收站**：软删除，保留天数可配（`TRASH_RETENTION_DAYS`），可还原、可清空
- **站点**：把文件夹发布成静态站点、相册、公开目录、文档站、播客 RSS、下载页、PDF 书架或导航页，走单独域名（`SITES_HOST`）；可设访问密码和自定义域名；支持 zip 部署与 GitHub Action
- **MCP**：`/mcp`（25 个工具，协议版本 2024-11-05 至 2025-11-25），网页端有试玩台 `/playground`，另有官方 Agent Skill（`skills/davflare/`）
- **WebDAV** Class 1/2，路径 `/webdav`；可以给每台设备单独发密码，支持只读或限定文件夹
- **登录与令牌**：HttpOnly 会话、可选通行密钥；访问令牌分 scope（api / mcp / webdav），可设只读、限定文件夹和有效期；同源 Origin 校验与边缘限流
- **浏览器扩展**（Chrome MV3）：书签库（数据在你自己的 WebDAV）加网盘视图，见 [extension/README.zh-CN.md](extension/README.zh-CN.md)
- `davflare-cli`、R2 上的 Agent 目录约定（`pull` / `push`）、定时备份方案
- 中 / 英界面

## 快速开始

前提：Cloudflare 账号开通 Workers **付费**套餐和 R2，本机有 Node.js 22.12+，并克隆本仓库（`git clone https://github.com/jamcaaxian/davflare.git`）。

```bash
npm ci
npx wrangler r2 bucket create <你的存储桶>        # 已有存储桶就跳过
# 编辑 wrangler.jsonc：r2_buckets[0].bucket_name 和 routes（你的自定义域名）
npx wrangler secret put WEBDAV_USERNAME
npx wrangler secret put WEBDAV_PASSWORD
npm run deploy
```

然后打开部署好的地址，用上面设的用户名和密码登录，再访问 `/setup` 做健康检查。可选变量（`SITES_HOST`、`TRASH_RETENTION_DAYS`、`WEBDAV_PUBLIC_READ`）、Images 绑定、自定义域名和 Pages 迁移见 [docs/deploy.zh-CN.md](docs/deploy.zh-CN.md)。

## 10 分钟搭一个免费的 Obsidian 同步

用 Obsidian 社区插件 [Remotely Save](https://github.com/remotely-save/remotely-save) 把库同步到 Davflare 的 WebDAV（`/webdav`），多台设备共用一份，不用额外服务器。

1. 按上面「快速开始」部署 Davflare，「设置 → 功能」里 WebDAV 开关保持打开（默认开）。
2. 打开「设置 → 集成 → **Obsidian 同步**」，点「复制服务器地址」（形如 `https://<你的域名>/webdav/`）和「复制用户名」。密码有两种：在「设置 → 访问令牌 → 新建令牌」里选「WebDAV 设备」生成设备专用密码（只显示一次，用户名随便填），或者直接用主密码 `WEBDAV_PASSWORD`。
3. Obsidian → 设置 → 第三方插件。新建的库要先点「**退出受限模式**」（开启社区插件），之后才会出现「**浏览**」按钮；点「浏览」，搜索安装并启用 **Remotely Save**。
4. Remotely Save 设置里：
   - 选择远程服务：**Webdav**
   - 服务器地址 / 用户名 / 密码：填第 2 步的内容
   - 鉴权类型：**basic**
   - 发送到服务器的 Depth header：保持默认 **只支持 depth='1'**
   - 远端基文件夹：留空（默认用库名，在 WebDAV 根目录下建同名文件夹）；两台设备库名不同时，改成同一个名字（单层，不能含 `/`），改完要点旁边的「**确认**」，再在弹出的对话框里点「**确认修改**」，否则不会保存
5. 点「检查可否连接」→「检查」，看到连接成功的提示。
6. 点左侧边栏的 Remotely Save 图标同步一次。第一次同步前插件会弹出「**同步算法有重大更新**」说明：勾选两个复选框后点「**同意**」（点「不同意」会停用插件）。
7. 第二台设备：建议先**新建一个同名的空库**，按第 3–5 步同样配置，再同步一次就能拿到同样的内容。

已实测（本地 Worker + 与插件相同的 `webdav` 客户端，按 Remotely Save 0.5.25 的请求序列模拟两台设备双向同步）：中文文件名、空格、`+ & ' % #` 等特殊字符、多层目录、空目录、PNG / PDF 附件、5MB / 12MB 大文件、删除、文件改名、目录改名，以及 depth='1' 与 depth='infinity' 两种列目录方式。

限制：单个文件需小于 100MB（Cloudflare 单次请求体上限）。PUT 100MB 及以上会返回 HTTP 413，所以请在 Remotely Save 设置里把「跳过大文件」（Skip Large Files）阈值设到 100MB 以下；Remotely Save 把改名同步为「删除旧文件 + 上传新文件」。


## 2 分钟把 Davflare 接到 Claude / Cursor

把 Cursor、Claude Desktop 或 Claude Code 接到同源 `POST /mcp`，用一枚访问令牌即可。

1. 部署 Davflare，在「设置 → 功能」保持 **API Key** 与 **MCP** 开启，到「设置 → 访问令牌」创建一枚带 MCP 权限的令牌。
2. 打开「设置 → 集成 → **AI 助手**」，复制或下载：
   - **Cursor** → `mcp.json`（`url` + `Authorization: Bearer ${env:DAVFLARE_API_KEY}`）
   - **Claude Desktop** → `claude_desktop_config.json`（`mcp-remote` 桥接；启动前把 `DAVFLARE_API_KEY` 写进环境变量）
   - **Claude Code** → 一条 `claude mcp add-json` 命令
3. 重启客户端，让它调用 `tools/list`。想先试试令牌能不能用，可以打开试玩台 `/playground`。

说明与样例：[docs/agents.zh-CN.md#2-分钟把-davflare-接到-ai-助手](docs/agents.zh-CN.md#2-分钟把-davflare-接到-ai-助手) · [`agents/examples/mcp-export/`](agents/examples/mcp-export/)。


## 两分钟免费 R2 AI 工作区（官方 skill）

让 Cursor / Claude / Codex 把你的 Davflare 网盘当工作区：存文件、建分享链接、`publish_site` 发布到 `sites/{slug}/`——同源 `/mcp`（约 25 个工具）+ Open API，**不新增接口**。

1. 部署 Davflare；在「设置 → 功能」保持 **API Key** + **MCP** 开启，并到「设置 → 访问令牌」创建令牌。
2. 先接线：「设置 → 集成 → **AI 助手**」（或 [`agents/examples/mcp-export/`](agents/examples/mcp-export/)）。设置 `DAVFLARE_API_KEY`，文件里不要写明文 `fd_…`。
3. 安装技能：
   ```bash
   npx skills add jamcaaxian/davflare --skill davflare -g -a cursor
   ```
   或「设置 → 集成 → **Agent 技能**」→ 复制 / 下载 `SKILL.md` 到 `~/.cursor/skills/davflare/`。
4. 让助手执行 `tools/list`，再试 `list` / `publish_site`（见 [`agents/examples/hello-site/`](agents/examples/hello-site/)）。

**Agent 技能**教 agent 怎么用；**AI 助手**卡片只导出客户端配置。说明：[docs/agents.zh-CN.md#官方-skill](docs/agents.zh-CN.md#官方-skill) · [`agents/examples/davflare-skill/`](agents/examples/davflare-skill/) · [`skills/davflare/`](skills/davflare/)。

## 10 分钟自建 Pastebin（文本快传）

网页端顶栏点 **文本快传**（移动端在「创建」菜单里）：粘贴文本 → 选过期时间与可选提取码 → 生成分享链接。文件会写成当前目录下的 `.txt`，再走现有 `/api/shares`，**不新增 API**。

打开链接即可等宽预览全文、一键复制，或下载 `.txt`。有提取码时先输入提取码（与普通分享相同）。适合临时传代码片段、日志、会议纪要——搜索「Cloudflare R2 自建 Pastebin」时正好能用上。

脚本侧仍可用：`PUT /webdav/.../note.txt` 后 `POST /api/shares`，落地页对 `Content-Type: text/plain` 自动走等宽预览。


## 10 分钟把 R2 当成免费备份盘（定时同步）

复用现有 `davflare-cli` 的 sync，不新增接口。

1. `npm i -g davflare-cli`，再 `davflare login --server https://<你的域名>`（CI 则用 Secrets：`DAVFLARE_SERVER` / `DAVFLARE_KEY`）。
2. 打开「设置 → 集成 → **定时备份**」 → 复制 **push** 或 **pull** 的 crontab 行（密钥只在 `~/.config/davflare`，不进复制文本）。
3. `crontab -e` 粘贴；或把 [`agents/examples/backup-cron/github-actions-backup.yml`](agents/examples/backup-cron/github-actions-backup.yml) 拷进你仓库的 workflows。

样例：[`agents/examples/backup-cron/`](agents/examples/backup-cron/)。同步语义见 [cli/README.md](cli/README.md)。


## 十分钟挂上软件下载页（「R2 上的 Releases」）

选中一个放安装包 / zip 的文件夹 → **发布为下载页**。Davflare 把文件复制进 `sites/{slug}/`，生成带 **文件名、大小、SHA-256** 的下载页；同目录若有 `README.md` 会渲染成更新说明。复制 `https://<SITES_HOST>/{slug}/`。复用现有静态站发布流程，**不新增 API**。

1. 部署并配置 `SITES_HOST`，保持 **站点** 开启。
2. 文件管理器里打开含 `.zip` / `.exe` / `.dmg` 等的文件夹（或选中该文件夹）→ **发布为下载页**。
3. 复制 `https://<SITES_HOST>/{slug}/` 发给别人即可。

与公开目录、相册、文档站、播客 RSS、导航站入口与文案均分开。样例：[`agents/examples/folder-downloads/`](agents/examples/folder-downloads/)。

## 十分钟挂上 PDF 资料库 / 电子书架

选中一个 PDF（可选 EPUB）文件夹 → **发布为书架**。Davflare 把文件复制进 `sites/{slug}/`，生成带 **文件名、大小、浏览器打开/下载** 的书架页；源文件若已有缩略图会复制为封面。复制 `https://<SITES_HOST>/{slug}/`。复用现有静态站发布流程，**不新增 API**。

1. 部署并配置 `SITES_HOST`，保持 **站点** 开启。
2. 文件管理器里打开含 `.pdf` / `.epub` 的文件夹（或选中该文件夹）→ **发布为书架**。
3. 复制 `https://<SITES_HOST>/{slug}/` 发给别人即可。

与软件下载页、文档站、相册、播客 RSS、公开目录、导航站入口与文案均分开。样例：[`agents/examples/folder-bookshelf/`](agents/examples/folder-bookshelf/)。

## 十分钟挂上播客客户端

选中一个音视频文件夹 → **发布为播客**。Davflare 把媒体复制进 `sites/{slug}/`，写出 **RSS 2.0** 的 `feed.xml`（enclosure 直链 `SITES_HOST`）和简易列表播放页。复用现有静态站发布流程，**不新增 API**。

1. 部署并配置 `SITES_HOST`，保持 **站点** 开启。
2. 文件管理器里打开含 `.mp3` / `.m4a` / `.mp4` 等的文件夹（或选中该文件夹）→ **发布为播客**。
3. 复制 `https://<SITES_HOST>/{slug}/feed.xml`，粘贴到 Apple 播客 / AntennaPod / 小宇宙 等客户端。

与相册、文档站、公开目录、导航站入口与文案均分开。样例：[`agents/examples/podcast-rss/`](agents/examples/podcast-rss/)。

## 手机 30 秒丢进免费 R2（iOS 快捷指令 / Android）

从系统分享菜单把照片或文件丢进免费 R2。打开「设置 → 集成 → **手机上传**」：复制填好的上传地址 / 鉴权头，自建一条 iOS 快捷指令（或把 curl 粘进 Android HTTP Shortcuts）。复用现有 `POST /api/upload`（网盘目录）与 `POST /api/images`（公开 CDN）——**不新增接口 / MCP**。

与 WebDAV 挂载、PicGo/ShareX、粘贴截图上图床、文件收集链接均不重复。

样例：[`agents/examples/mobile-upload/`](agents/examples/mobile-upload/)。

## 粘贴截图，两秒拿 CDN 链

在**文件管理器**、**`/images` 图床页**或**设置 → 集成（图床客户端卡片）**按 **Ctrl/Cmd+V**，剪贴板里是截图就会上传到现有 `POST /api/images`——**不新增接口**——toast 一键复制 `https://<SITES_HOST>/i/{id}`。在文件管理器里同一张图还会入队到当前目录。

顶栏「文本快传」仍只处理文本分享；粘贴图片不会打开文本 Paste 对话框。

说明样例：[`agents/examples/paste-image-host/`](agents/examples/paste-image-host/)。

## 10 分钟把 R2 变成 Markdown 图床

把 R2 当成私有 Markdown 图床（PicGo / ShareX / Typora）。复用 `POST /api/images`，**不新增接口**。

1. 部署并配置 `SITES_HOST`，保持 **API Key** 与 **图床** 开启，创建一枚访问令牌（`fd_…`，在「设置 → 访问令牌」）。
2. 打开「设置 → 集成 → **图床客户端**」：
   - **ShareX** — 下载 `.sxcu`，替换 `YOUR_API_KEY` 后导入。
   - **Typora** — 复制一行 Custom Command 的 curl（先换密钥；`$1` 为本地文件）。
   - **PicGo / PicList** — 安装 [`picgo-plugin-davflare`](picgo-plugin-davflare/)（本地目录，或仓库主人 npm publish 后 `picgo install picgo-plugin-davflare`）。
3. 上传一张测试图（或在文件管理器 / `/images` / 设置 → 集成 **Ctrl/Cmd+V** 粘贴截图）；公开地址为 `https://<SITES_HOST>/i/{id}`。

说明：[docs/sites.zh-CN.md#10-分钟把-r2-变成-markdown-图床](docs/sites.zh-CN.md#10-分钟把-r2-变成-markdown-图床) · [`agents/examples/image-host-export/`](agents/examples/image-host-export/) · [`picgo-plugin-davflare/`](picgo-plugin-davflare/)。


## 文档

| 主题 | 链接 |
| --- | --- |
| 部署（Workers）、环境变量、Images 绑定、Pages 迁移、功能开关、部署后 `/setup` 检查清单 | [docs/deploy.zh-CN.md](docs/deploy.zh-CN.md) |
| WebDAV 客户端与限制；**兼容实测表 + litmus** | [docs/webdav.zh-CN.md](docs/webdav.zh-CN.md) · [docs/webdav-clients.zh-CN.md](docs/webdav-clients.zh-CN.md) |
| 开放接口、鉴权方式与 MCP（含对话分享 / 目录打 zip 示例、`/playground`） | [docs/API.zh-CN.md](docs/API.zh-CN.md) |
| 静态站点与图床；**播客 RSS / 软件下载页 / 粘贴截图 / PicGo / 手机上传** | [docs/sites.zh-CN.md](docs/sites.zh-CN.md) · [agents/examples/podcast-rss/](agents/examples/podcast-rss/) · [agents/examples/folder-downloads/](agents/examples/folder-downloads/) · [agents/examples/folder-bookshelf/](agents/examples/folder-bookshelf/) · [agents/examples/paste-image-host/](agents/examples/paste-image-host/) · [picgo-plugin-davflare/](picgo-plugin-davflare/) · [agents/examples/image-host-export/](agents/examples/image-host-export/) · [agents/examples/mobile-upload/](agents/examples/mobile-upload/) |
| GitHub Action —— CI 一步发布构建目录为静态站（`uses: jamcaaxian/davflare@main`） | [docs/sites.zh-CN.md#github-actiondeploy-to-davflare-site](docs/sites.zh-CN.md#github-actiondeploy-to-davflare-site) |
| Agent 目录约定（`pull` / `push`）；MCP 一键导出；**官方 Agents 技能** | [docs/agents.zh-CN.md](docs/agents.zh-CN.md) · [skills/davflare/](skills/davflare/) · [agents/examples/davflare-skill/](agents/examples/davflare-skill/) · [agents/examples/mcp-export/](agents/examples/mcp-export/) |
| 命令行（`davflare-cli`）；定时备份（crontab + Actions） | [cli/README.md](cli/README.md) · [agents/examples/backup-cron/](agents/examples/backup-cron/) |
| Chrome 扩展（安装、书签、网盘视图） | [extension/README.zh-CN.md](extension/README.zh-CN.md) |
| 书签可移植性 | [docs/bookmarks-portability.zh-CN.md](docs/bookmarks-portability.zh-CN.md) |
| 架构、鉴权模型、R2 布局、测试（`npm test`、`npm run test:e2e`、`npm run test:litmus`） | [docs/architecture.md](docs/architecture.md) |

## 开发与发布

- `develop` 是开发分支；`main` 只接收发布。
- 推送前在本机运行 `npm run check`：类型检查、lint、格式、单元测试、构建 + API 端到端（Docker 在运行时再加 WebDAV litmus）、CLI 测试和扩展打包。不需要 GitHub Actions；[CI 工作流](.github/workflows/ci.yml)做同样的检查，只在手动启动时运行。
- `npm run release -- X.Y.Z` 在干净且已推送的 `develop` 上发布：设置版本号、运行 `npm run check`、合并进 `main`、打 `vX.Y.Z` 标签、推送、用 `gh` 创建附带 Chrome 扩展（`davflare-extension-vX.Y.Z.zip`）的 GitHub Release **草稿**，再用 wrangler 部署。最后在 GitHub 上发布草稿。`DRY_RUN=1` 只做检查不改动任何东西；`SKIP_DEPLOY=1` 跳过部署。

## 与原项目的关系

Davflare 起源于 [fanchenggang/Davflare](https://github.com/fanchenggang/Davflare)（本仓库的基线是它的提交 `79d16fd`），感谢原作者。现在它在这里独立开发，有自己的功能和路线。

- **v2 是完整重写**（Workers + Static Assets、React、Tailwind、shadcn/ui），但**保留了原项目的全部功能**。开放接口、WebDAV 行为、MCP 工具名和参数、R2 数据布局都保持兼容，所以从原版部署可以零迁移切换过来，见 [docs/deploy.zh-CN.md](docs/deploy.zh-CN.md#从-pages-版迁移)。
- **两边选择性同步**：本项目有时会同步原项目的新功能，这里做得好的改动也可能以 PR 的形式提回原项目。
- **许可证**：沿用原项目，[MIT](./LICENSE)。原作者的版权声明（Siyu Long）和许可声明保留在 `LICENSE` 中，旁边是 v2 作者（jamcaaxian）的版权行。

## 致谢

- [fanchenggang/Davflare](https://github.com/fanchenggang/Davflare) by [fanchenggang](https://github.com/fanchenggang)：Davflare 的出发点。
- [longern/FlareDrive](https://github.com/longern/FlareDrive) by [longern](https://github.com/longern) —— 最初的 fork 来源；本项目此后已全面重写。内部对象前缀仍为 `_$flaredrive$/`。
- [r2-webdav](https://github.com/abersheeran/r2-webdav) by [abersheeran](https://github.com/abersheeran) —— WebDAV 实现。
- [HamHome](https://github.com/bingoYB/ham_home) by [bingoYB](https://github.com/bingoYB) —— 书签库交互参考，感谢开源。

## 许可证

[MIT](./LICENSE)
