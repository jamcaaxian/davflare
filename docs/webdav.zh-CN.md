# WebDAV

[English](webdav.md) | [中文](webdav.zh-CN.md)

← [README](../README.zh-CN.md)

地址：`https://<your-domain.com>/webdav/`

可用任意 WebDAV 客户端（例如 [Cx File Explorer](https://play.google.com/store/apps/details?id=com.cxinventor.file.explorer) 或 [BD File Manager](https://play.google.com/store/apps/details?id=com.liuzho.file.explorer)）。填入上述地址，再用下面任一种凭据（HTTP Basic）：

- **设备专用密码（推荐）。** 在「设置 → **访问令牌**」点「新建令牌」→「WebDAV 设备」。令牌只显示一次，把它当作**密码**填入，用户名随意。每台设备一个可单独吊销的密码，可以设为**只读**、**限定在某个文件夹**（客户端只能看到这个文件夹），还能设置**有效期**。任何带 `webdav` scope 的令牌用法都一样。
- **主账号凭据**，即部署时设置的 `WEBDAV_USERNAME` / `WEBDAV_PASSWORD`。

「设置 → **WebDAV**」页会显示地址、是否开启公开读取，并给出填好你地址的 Finder、Windows、iOS、Android、rclone、Obsidian、Legado 分步指南；不会显示密码。

单个文件需小于 **100MB**（Cloudflare 单次请求体上限，Davflare 会拒绝 100MB 及以上的 PUT）。超限会返回 **HTTP 413**（提示使用网页上传）。大文件请走网页端分片上传。

需要了解的行为：

- 关闭 **WebDAV** 开关（设置 → 功能）后，`/webdav` 对外部客户端返回 404，网页端不受影响。关闭 **API Key** 开关同样会让设备密码失效。
- `WEBDAV_PUBLIC_READ=1` 时允许匿名 `GET`、`HEAD`、`PROPFIND`、`OPTIONS`。
- 带 `?exp=…&sig=…` 的地址是 `GET /api/file-link`（拥有者）签发的文件签名链接：一到两小时内无需凭据即可对这一个文件 `GET`/`HEAD`。浏览器扩展就是靠它边下边播媒体。
- 通过 WebDAV 的 `DELETE` 会把条目移入**回收站**（和网页端是同一个），所以同步客户端配置出错也能找回。对根目录 `DELETE` 返回 403；删除超过 3000 个对象的目录树，会在改动之前被拒绝（507）。
- 客户端在 `PUT` 时发送 `X-OC-Mtime`，会设置文件的修改时间。

## 用 rclone 挂载（可选）

1. `rclone config` → New remote → 类型 `webdav` → URL `https://<your-domain.com>/webdav/` → vendor `other` → 用户名随意，密码 = 设备专用密码（或主账号的 `WEBDAV_USERNAME` / `WEBDAV_PASSWORD`）。
2. 「设置 → 功能」里保持 WebDAV 开关打开。
3. `rclone ls davflare:`（远程名随你）应能列出网盘根目录。

部署与环境变量见 [deploy.zh-CN.md](./deploy.zh-CN.md)。

## 客户端兼容实测

实测表（rclone、litmus、Remotely Save、Legado 等）与 litmus CI 见 [webdav-clients.zh-CN.md](./webdav-clients.zh-CN.md)。
