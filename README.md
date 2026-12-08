<!-- vc-en-readme -->
# Video Cards

Turn video links into cover cards inside Markdown notes and Canvas boards. The plugin renders a video cover card, plays the video inline when a platform embed or direct stream is available, and can parse the link with yt-dlp from the card corner. It also supports inserting a blank card and pasting a link to auto-generate a cover, plus a right-click insert menu in Canvas.

## Features

- Insert video cover cards in Markdown notes (code block language vcard) and on Canvas.
- Inline playback for Bilibili and YouTube via embeds; other platforms fall back to a direct mp4 stream when yt-dlp resolves one, otherwise an open-in-browser action.
- Card-corner parse action powered by yt-dlp (title, cover, duration, uploader, direct URL), with local caching.
- Blank-card flow: paste a video URL and the cover is generated automatically.
- Canvas right-click context menu to insert a card.
- Built-in platform catalog and connectivity checks for Bilibili, YouTube, AcFun, Douyin, X, Xiaohongshu, Instagram, Facebook, TikTok, Vimeo, Twitch and SoundCloud.

## Permissions and privacy

- Filesystem (Node fs): reads the plugin own settings and cache, and optionally the sibling video-crawl plugin configuration; it does not browse arbitrary files.
- Shell (child_process): only spawns the local yt-dlp binary to parse video URLs you explicitly submit.
- Clipboard: read only when you use the paste or clipboard insert action to read a link you copied.
- Network access is limited to the supported video platforms, yt-dlp checks and a user-configured proxy.

## Installation

1. In Obsidian, open Settings, then Community plugins.
2. Search for Video Cards, install and enable it.
3. Desktop only (macOS, Windows, Linux). Parsing requires a local yt-dlp binary; the plugin can detect the bundled yt-dlp of the sibling video-crawl plugin.

---

# 视频卡片 Video Cards（Obsidian 插件）

把视频链接渲染成封面卡片，支持 Markdown 笔记与 Canvas 画布，可在 Obsidian 内播放，卡片右下角可调用 yt-dlp 爬取解析；插入弹窗内置常用平台列表与连通性检测。

- 插件 ID：`video-cards`
- 版本：0.1.3
- 适用：Obsidian 1.4.0+，桌面端（macOS / Windows / Linux；解析依赖本机 yt-dlp 子进程）

## 启用 / 更新

1. 打开 Obsidian → 设置（`⌘,`）→ 社区插件（第三方插件）。
2. 找到 **视频卡片 Video Cards**，把开关**关闭再打开**（或重启 Obsidian），以加载最新代码。
3. 若列表里没有：点「刷新」，或重启一次 Obsidian。

> 插件文件位于当前仓库 `.obsidian/plugins/video-cards/`。若 Obsidian Sync 把它同步掉了，把插件目录重新放回该路径再启用。

## 用法

### 1. 在 Markdown 里插入卡片

- 命令面板（`⌘P`）执行 **「插入视频卡片（输入或选中链接）」**：
  - 若编辑器里已选中视频链接，直接生成；
  - 否则弹窗粘贴链接，自动解析封面后在光标处插入。
- 也可执行 **「从剪贴板插入视频卡片」**。
- **编辑器右键**：在笔记**编辑视图**右键 →「插入视频卡片…」；若先选中了视频链接，菜单项会变成「将选中链接转为视频卡片」。阅读视图需先按 `⌘E` 切回编辑视图。

生成的代码块如下（语言必须是 `vcard`）：

````markdown
```vcard
url: https://www.bilibili.com/video/BVxxxxxxxx
title: 视频标题
cover: https://封面图地址
platform: bilibili
duration: 209
uploader: UP主
```
````

极简写法：代码块里只放一行链接也可以，渲染时会自动补封面（B站 / YouTube 走公开接口，其它平台点卡片右下角「解析」）。

### 2. 卡片交互

- **点击封面 / 标题**：在 Obsidian 内打开播放窗口。
  - B站、YouTube：优先平台内嵌播放器（iframe）；
  - 其它平台：若 yt-dlp 解析出 mp4 直链则用 `<video>` 播放，否则提供「在浏览器打开」。
- **右下角「⤓ 解析」**：调用 yt-dlp 抓取标题、封面、时长、UP主与直链，成功后刷新卡片并缓存。
- **「下载」按钮**：复用已安装的「视频抓取 video-crawl」插件下载到仓库（需启用该插件）。

### 3. 在 Canvas 画布插入卡片（支持右键）

1. 先打开一个 Canvas 画布；
2. 方式一（推荐）：在画布空白处**右键** →「插入视频卡片…」；
3. 方式二：命令面板执行 **「在当前画布插入视频卡片」**；
4. 粘贴链接后，插件会在 `视频卡片/` 目录生成一张卡片笔记，并作为文件节点放入画布。

> 不同 Obsidian 版本的画布内部接口可能有差异；若节点创建失败，插件会自动改为打开卡片笔记，可手动拖入画布。

### 4. 插入弹窗的平台列表与检测

弹窗底部列出常用平台：**B站、YouTube、AcFun、抖音、X / Twitter、小红书、Instagram、Facebook、TikTok、Vimeo、Twitch、SoundCloud**。

- **检测引擎**：检查本机 yt-dlp 版本与可用性。
- **检测全部平台**：串行实测内置测试链接，显示成功 / 耗时 / 失败原因，结果缓存在 `data.json`，下次打开先显示缓存。
- **B站**走公开接口，秒级检测；**YouTube 等**走 yt-dlp，国内直连可能需要代理；**X / 小红书 / Instagram / Facebook / 抖音**通常需要浏览器 cookies。
- 没有内置测试链接的平台（如抖音、X）显示「内核支持 · 贴链接解析」，直接粘贴该平台视频链接即可。
- 检测结果只反映**当前网络 / 登录态**，失败不等于插件不支持；在设置里配置代理 / cookies 后可重新检测。

## 设置

设置 → 社区插件 → 视频卡片：

- **yt-dlp 路径**：留空自动探测，优先复用 `video-crawl` 插件自带的 `bin/yt-dlp`，其次系统 PATH；可点「检测」。
- **默认播放方式**：自动 / 平台 iframe / yt-dlp 直链 / 仅外部浏览器。
- **解析代理、浏览器 Cookies**：留空时自动跟随「视频抓取 video-crawl」的配置（如 `http://127.0.0.1:7897`、`chrome`）。
- **卡片宽度**、是否显示「解析 / 下载」按钮、封面缓存清除。

## 支持平台与限制

- yt-dlp 内核支持 **1700+ 站点**；封面快速解析目前覆盖 B站、YouTube，其余平台由 yt-dlp 解析。
- YouTube 高清、X 等可能需要 cookies / 代理；请在设置中配置（与 video-crawl 共用同一套 yt-dlp）。
- 不支持 DRM 付费视频、私密直播。
- 解析结果缓存在插件 `data.json`，清除缓存后下次重新解析。

## 隐私与权限说明

本插件以本地运行为主，不含客户端遥测、动态广告或自更新逻辑，`main.js` 为未混淆的 CommonJS 源码。

**网络访问（仅在插入 / 解析 / 检测视频时发起）：**

- `api.bilibili.com`：读取 B站视频的公开标题、封面、时长与 UP 主信息。
- `www.youtube.com/oembed`、`img.youtube.com`：读取 YouTube 视频标题与封面缩略图。
- 本机 `yt-dlp` 子进程：在你点击「解析」或「检测」时，按视频链接访问对应平台（如 YouTube、X、抖音、Instagram 等）以获取可播放地址与元数据；具体目标站点由你输入的链接决定。

**本机文件与子进程：**

- 会在本机启动 `yt-dlp` 子进程（需自行安装，可在设置指定路径；留空时尝试复用同仓库 `video-crawl` 插件自带的二进制）。
- 配置浏览器 cookies 时，会通过 `yt-dlp --cookies-from-browser` 在本机读取浏览器登录态，仅用于向对应平台发起解析请求，不会上传或外发。
- 解析缓存写入插件目录内的 `data.json`（仅本地，不随仓库发布）；探测系统 yt-dlp 时会检查 `/opt/homebrew/bin`、`/usr/local/bin` 等常见路径是否存在。

插件不会收集或上传你的视频链接、cookies 或个人数据到任何第三方服务器。

## 故障排查

- **改了代码但没生效**：在 设置 → 社区插件 里把「视频卡片」关闭再打开，或重启 Obsidian（插件不会热重载 main.js）。
- **卡片显示为代码块原文**：确认代码块语言是 `vcard`，且在阅读视图 / 实时预览中查看。
- **封面空白**：点右下角「解析」；B站图床已设置无 Referer 加载，若仍失败可检查网络 / 代理。
- **解析失败 / 检测超时**：先点设置里的「检测」确认 yt-dlp 可用；本机 `video-crawl` 自带的 PyInstaller 版 yt-dlp 首次启动可能需要 30–50 秒（系统校验 / 解压），属正常现象。也可用 `brew install yt-dlp` 安装系统版并在设置里指定路径以加快启动。错误末尾多为网络、cookies 或平台反爬提示。
- **画布没有出现节点**：按提示打开生成的卡片笔记，手动拖入 Canvas。
- **右键没有「插入视频卡片」**：Markdown 右键菜单仅在编辑视图生效；Canvas 右键菜单需在画布内空白处触发。
