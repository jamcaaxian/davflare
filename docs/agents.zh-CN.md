# Davflare Agent 目录约定（v2）

仓库示例（不在 R2 树里）：[`skills/davflare/`](../skills/davflare/) —— **官方 Agent Skill**（`npx skills add jamcaaxian/davflare --skill davflare`）；[`agents/examples/davflare-skill/`](../agents/examples/davflare-skill/) —— 安装说明；[`agents/examples/hello-site/`](../agents/examples/hello-site/) —— 可复现的 `publish_site` / `image_upload` 剧本；[`agents/examples/obsidian-sync/`](../agents/examples/obsidian-sync/) —— Obsidian（Remotely Save）同步配置与 WebDAV 自检；[`agents/examples/mcp-export/`](../agents/examples/mcp-export/) —— Cursor / Claude Desktop MCP 客户端配置（仅环境变量占位）；[`agents/examples/backup-cron/`](../agents/examples/backup-cron/) —— `davflare sync` 的 crontab + GitHub Actions（Secrets：`DAVFLARE_SERVER` / `DAVFLARE_KEY`，文件里不写明文密钥）。

把 Cursor（以及后续 Codex / Claude / OpenCode）的 **skills**、**rules**、**MCP 片段**按固定目录放进 R2。v2 增加 MCP `pull` / `push` 自动走这棵树（网页端仍可用）。不做文件监听。密钥不当文件存。

同名文件的合并顺序：**project 覆盖 agent 覆盖 global**。

## 远端目录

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
    {project}/             # 仓库或工作区名，例如 Davflare
      skills/{name}/SKILL.md
      rules/
      mcp/
```

agent 用小写（`cursor`，不要 `Cursor`）。project 与仓库/工作区名一致。

| 类型 | 目录里放什么 |
| --- | --- |
| `skills/{name}/SKILL.md` | 每个技能一个子目录（可带辅助文件） |
| `rules/` | Cursor 的 `.mdc` 规则（或 `AGENTS.md`） |
| `mcp/` | 只放 `mcp.json` — **占位符，不要明文密钥** |

示例 key：

- `agents/global/skills/commit/SKILL.md`
- `agents/cursor/rules/typescript.mdc`
- `agents/cursor/mcp/mcp.json`
- `agents/cursor/Davflare/skills/pages-deploy/SKILL.md`
- `agents/cursor/Davflare/mcp/mcp.json`

## Cursor 落地路径

| 层 | skills | rules | mcp |
| --- | --- | --- | --- |
| global / agent | `~/.cursor/skills/<name>/SKILL.md` | `.mdc` 拷到 `~/.cursor/rules/`（或当作 User Rules） | `~/.cursor/mcp.json` |
| project | `<仓库>/.cursor/skills/<name>/SKILL.md` | `<仓库>/.cursor/rules/*.mdc` | `<仓库>/.cursor/mcp.json` |

Cursor 的 `mcp.json` 支持在 `headers` / `url` 里写 `${env:NAME}`。用这个。不要上传带 `Bearer fd_…` 或粘贴出来的 token 的文件。

远端应保存的安全示例（不要存活密钥）：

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

## pull / push（v2）

`GET /api/list` 和 MCP `list` 仍是 **Depth 1**。请用 `pull` / `push`，不必手走目录。

`pull` 参数：`agent`（可选，如 `cursor`）、`project`（可选；需要 `agent`）、`type` 可选过滤（`skills` | `rules` | `mcp`）。会走 `agents/{global|agent|agent/project}/{skills|rules|mcp}/`，返回目录树和文件内容。每个文件带 `layer`、`rel` 和远端 `key`。客户端合并顺序：**project 覆盖 agent 覆盖 global**。超过 1 MiB 的文件只带第一页（`part`、`totalParts` 和一条 `note`），其余用 `download` 加 `part=N` 读取。单次 `pull` 总共最多内联 **8 MiB** 内容：放不下的文件只列出并附 `note`、不带内容，请用 `download` 读取。

`push` 参数：同样的 `agent` / `project`，加上 `files: [{ path, content, encoding? }]`。路径相对该层根目录（两者都省略则写 `agents/global/`）。需要时自动建父目录。`mcp.json` 必须用 `${env:...}` 占位符——明文密钥（`fd_…`、不是 `${env:…}` 的 `Bearer`）会被拒绝。`push` 会先校验**每一个**文件（路径、内容、`mcp.json` 占位符、整次调用合计 25 MB），全部通过才写入，所以有问题的条目不会留下写了一半的结果。没有本地磁盘监听；由 agent 带着文件内容调用工具。

访问令牌的限制和别处一样：只读令牌不能 `push`；带 `root` 的令牌只能看到、写入目录树里自己范围内的部分。

需要时仍可用 Depth-1 的 `list` + `download` / `upload`。MCP 上传超过 1 MiB 会自动分块（上限 25 MB）；再大走网页端或 davflare-cli。

v3 可能再接其它 agent 和冲突策略。不要自动同步、不要监听本地磁盘。



## 官方 skill

可安装的说明书：让 Cursor / Claude / Codex 用 `/mcp`（25 个工具）与开放接口。

```bash
npx skills add jamcaaxian/davflare --skill davflare
npx skills add jamcaaxian/davflare --skill davflare -g -a cursor
```

或把 [`skills/davflare/SKILL.md`](../skills/davflare/SKILL.md) 拷到 `~/.cursor/skills/davflare/SKILL.md`。已上线的网盘可在「设置 → 集成 → **Agent 技能**」复制/下载同一份文案（会填入你的域名）。

该卡片与 **AI 助手** 卡片不同：后者导出客户端配置来接线；前者教 agent 接好后怎么用。说明见 [`agents/examples/davflare-skill/`](../agents/examples/davflare-skill/)。

## 2 分钟把 Davflare 接到 AI 助手

使用同源 `POST /mcp` 和一枚访问令牌。优先用「设置 → 集成 → **AI 助手**」（复制或下载）。令牌只放环境变量，不要写进下载文件。

1. 打开「设置 → 功能」，保持 **API Key** 与 **MCP** 开启。再到「设置 → **访问令牌**」点「新建令牌」→「AI 助手」，创建一枚令牌（只显示一次；可选只读或限定文件夹）。
2. 在「设置 → 集成 → **AI 助手**」卡片上：
   - **Cursor：** 复制/下载 `mcp.json`，保存为 `~/.cursor/mcp.json` 或仓库内 `.cursor/mcp.json`。
   - **Claude Code：** 复制 `claude mcp add-json` 命令，在终端里运行一次。
   - **Claude Desktop：** 复制/下载 `claude_desktop_config.json`，把 `davflare` 段合并进 Claude 配置（macOS `~/Library/Application Support/Claude/claude_desktop_config.json`，Windows `%APPDATA%\Claude\claude_desktop_config.json`）。Claude Desktop 只支持本地 stdio，因此导出用 [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) 桥接远程 `/mcp`。
3. 把 `DAVFLARE_API_KEY` 设成你的令牌（启动客户端前 `export DAVFLARE_API_KEY=fd_…`）。Cursor 读取 `mcp.json` 里的 `${env:DAVFLARE_API_KEY}`；Claude Desktop / `mcp-remote` 在 header 参数里展开 `${DAVFLARE_API_KEY}`。
4. 完全退出并重新打开客户端。让它列出 Davflare 工具（`tools/list`），或打开 [`agents/examples/hello-site/`](../agents/examples/hello-site/)。

静态样例：[`agents/examples/mcp-export/`](../agents/examples/mcp-export/)。浏览器试玩台 `/playground`（登录后直接用你的会话，也可以粘贴令牌）适合在接客户端之前先冒烟测一下令牌。

## 网页端

文件浏览器可以直接建、改这套 `agents/…` 目录。这是不经过 MCP 客户端时的正式管理方式。
