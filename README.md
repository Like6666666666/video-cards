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
- Card remarks and notes (v0.2.0): `vcard` supports `note`, `notes` (multi-line), `tags`, `category`, `videoType`; notes are rendered on the card and can be edited in place (written back to the code block).
- VPS integration (v0.2.0): import `vps-obsidian-cards.json` exported by the VPS app (or its `links.json` / `crawl.json`) to generate cards in bulk with the VPS remarks and notes attached.
- Rich notes and VPS note sync (v0.3.0): card `note` / `notes` render as Markdown via Obsidian `MarkdownRenderer` (images, Mermaid, MathJax, fenced code, tables); `vcard` blocks use dynamic fences when the note contains backticks; VPS note sync can pull/push notes and images through `<card>/attachments/`.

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
- 版本：0.3.0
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

### 4. 卡片备注 / 笔记（v0.2.0，v0.3.0 支持富文本）

`vcard` 代码块在 `url / title / cover / platform / duration / uploader` 之外，新增支持：

| 字段 | 说明 |
|---|---|
| `note` | 备注 / 笔记（v0.3.0 起按 Markdown 渲染：图片、Mermaid、MathJax 公式、代码块、表格、列表） |
| `notes` | 多行笔记，支持 `notes: \|` / `>` 块标量与任意显式缩进；同样按 Markdown 渲染 |
| `tags` | 标签，逗号分隔（显示为 `#标签` chips） |
| `category` / `videoType` | 分类 / 内容类型 chips |
| `favorite` / `archived` | `true` / `false` |
| `vpsId` / `vpsSource` / `updatedAt` | VPS 来源标识（导入时写入） |

- 卡片底部点 **「✎ 备注」**：弹窗内的「备注」「补充笔记」改为多行文本框（textarea），可编辑 Markdown / 图片 / Mermaid / 公式；保存会写回当前笔记的 `vcard` 代码块并即时刷新卡片。
- `note` / `notes` 渲染（v0.3.0）：优先调用 Obsidian 自带 `MarkdownRenderer.render`，因此图片、`![[笔记]]` 嵌入、Mermaid、MathJax/LaTeX、代码高亮与表格的显示效果与 Obsidian 一致；不可用时回退内置 Markdown 渲染。
- 动态围栏（v0.3.0）：当笔记内容包含三个反引号时，写回 `vcard` 代码块会自动改用 4 个及以上反引号（或波浪线）作围栏，解析同时支持 3+ 反引号与波浪线，不再插入零宽字符，旧卡片保持兼容。
- 手写示例：

````markdown
```vcard
url: https://www.bilibili.com/video/BVxxxxxxxx
title: 视频标题
note: 一句话备注
notes: |
  第一行笔记
  第二行笔记
tags: 教程, 收藏
```
````

### 5. 导入 VPS 链接与笔记（VPS → 视频卡片，v0.2.0）

在 VPS 软件首页点「导出到 Obsidian 视频卡片」后（默认导出到 `应用文档/VPS导出/`，内含 `vps-obsidian-cards.json` 与 `cards/`）：

1. Obsidian 命令面板执行 **「导入 VPS 链接与笔记（视频卡片）」**；或 设置 → 视频卡片 → **VPS 联动** →「打开导入窗口」。
2. 填 **VPS 导出路径**（可以是 `vps-obsidian-cards.json`、它所在目录，或 VPS 的 `links.json` / 视频抓取 `crawl.json`；留空自动找 `<仓库>/VPS导出/vps-obsidian-cards.json`）。
3. 点「读取预览」查看条数与带备注数量 → 选择「仅导入带备注 / 笔记的条目」「覆盖已存在的同名卡片」→ 点「开始导入」。
4. 卡片生成在 `视频卡片/VPS/`（可在设置修改），每张卡片带 `vcard` 代码块（含备注 / 笔记 / 标签 / 分类），可直接显示与继续编辑。
5. 已导入的卡片默认不会被覆盖，保留你在 Obsidian 里写的新备注；需要以 VPS 为准时打开「覆盖已存在卡片」。

> 也可以把 VPS 导出目录里的 `cards/*.md` 直接复制进 Obsidian 仓库，卡片同样能被渲染，备注与笔记一样显示。

### 6. VPS 笔记双向互通与附件（v0.3.0）

VPS v1.1.0 起，笔记页右上角同步按钮会扫描 VPS 设置里配置的「视频卡片笔记互通目录」（例如本插件的 `视频卡片/VPS/`）并与链接库笔记双向合并：Obsidian 卡片文件较新时拉取到 VPS，VPS 较新时只改写卡片 `vcard` 代码块内的 `note` 字段（保留其他字段顺序与卡片正文）。

- **卡片侧无需手动操作**：用本插件的「✎ 备注」编辑并保存即可；插件会保留你在卡片里写的 Markdown、图片、Mermaid 与公式。
- **图片附件**：VPS 推送笔记时会把笔记引用的图片复制到卡片同目录的 `attachments/`，并把 `vps-asset://<文件名>` 改写为 `attachments/<文件名>`；VPS 拉取时会识别 `![[图片名]]`、`![[attachments/图片名]]` 与标准 Markdown 本地图片并转回 `vps-asset://` 存入 VPS 资源库。
- **导入 VPS 导出目录（v0.3.0）**：`importVpsData` 读取 `vps-obsidian-cards.json` 或导出目录时，会从 JSON 的 `assets` 清单 / 同级 `assets/` 目录复制图片到目标卡片文件夹的 `attachments/`，只改写成功复制的资源引用，导入完成提示会显示「附件 N」。
- **兼容**：本插件 v0.3.0 同时支持 VPS 导出卡片里的 `../assets/<文件名>` 相对路径图片；`note` / `notes` 中的内容不会被插件改写，只有用户在备注弹窗保存时才更新 `vcard` 块。

### 7. 插入弹窗的平台列表与检测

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
- **VPS 联动**：VPS 导出路径、导入目标文件夹（默认 `视频卡片/VPS`）、覆盖已存在卡片开关、「打开导入窗口」。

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
- **导入 VPS 提示无法读取文件**：确认路径指向 `vps-obsidian-cards.json` / `links.json` / `crawl.json` 或所在目录；Windows 路径请用绝对路径（如 `C:\Users\你\Documents\VPS导出`）。
- **导入后没看到备注**：VPS 里对应链接 / 爬取任务需要有备注或简介；导入时不要勾选「仅导入带备注」以外的过滤，且「覆盖已存在卡片」关闭时不会更新旧卡片。
- **卡片备注显示成源码 / Mermaid 或公式不渲染**：确认使用 v0.3.0 并在阅读视图或实时预览中查看；若卡片内笔记含三个反引号，插件会自动用 4 个反引号围栏，手工编辑时也请保留外层围栏数量不少于内容中的反引号数量。
- **VPS 同步后图片不显示**：确认卡片同目录有 `attachments/<文件名>`，或 VPS 导出目录下有 `assets/<文件名>`；缺失附件时 VPS 会保留原 URI 并在结果弹窗中提示，不会中断其他卡片同步。
