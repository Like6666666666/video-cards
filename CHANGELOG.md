# 更新日志

## 0.3.0 - 2026-12-31

- 卡片笔记富文本渲染：`note` / `notes` 容器加 `vc-note-md`，优先使用 Obsidian `MarkdownRenderer.render` 渲染 Markdown（图片、Mermaid、MathJax 公式、代码高亮、表格、列表与嵌入），不可用时回退内置 Markdown 渲染 / 纯文本显示；补全对应样式（长内容换行、表格与代码横向滚动、图片自适应宽度）。
- `vcard` 代码块动态围栏：内容包含三个反引号时改用 4 个及以上反引号（或波浪线）围栏，移除零宽字符打散方案；`parseVcardSource` / 写回逻辑支持 3+ 反引号与波浪线围栏，并修复任意键 `|` / `>` 块标量、折叠块与显式缩进解析。
- 备注编辑弹窗改为多行文本框（`textarea`），支持直接编辑 Markdown / 图片 / Mermaid / 公式；保存写回 `note` 并移除旧 `notes` 字段。
- 导入 VPS 数据支持 `assets` 附件：读取 `vps-obsidian-cards.json` 的 `assets` 清单或同级 `assets/` 目录，将图片复制到卡片文件夹的 `attachments/`，并把 `vps-asset://<文件名>` 改写为 `attachments/<文件名>`（只改写复制成功的资源），导入完成提示显示附件数量。
- 更新卡片代码块改用动态围栏查找（`findVcardFence`），修复含反引号笔记写回失败的问题。
- 导出测试辅助函数 `fenceForText`、`assetNamesIn`、`rewriteAssetUris`、`findVcardFence`、`renderNoteMarkdown`；测试增至 15 项全部通过。

## 0.2.0 - 2026-12-26

- 卡片新增备注 / 笔记能力：`vcard` 代码块支持 `note`（备注）、`notes`（多行笔记，支持 `|` 块标量与缩进续行）、`tags`、`category`、`videoType`、`favorite`、`vpsId`、`updatedAt` 字段；卡片上显示标签与备注 / 笔记区域。
- 卡片底部新增「✎ 备注」按钮：弹窗编辑备注与多行笔记，保存后写回当前笔记的 vcard 代码块并即时刷新。
- 新增「导入 VPS 链接与笔记」命令与设置区：读取 VPS 导出的 `vps-obsidian-cards.json`（也兼容 `links.json` / 视频抓取 `crawl.json` 或所在目录），批量生成卡片笔记到「视频卡片/VPS」，备注与笔记一并写入；支持路径预览、仅导入带备注、覆盖 / 跳过已存在卡片。
- 生成卡片文件名与 VPS 导出目录里的卡片规则一致（标题 + URL 短哈希），避免重复导入产生重复卡片。
- 内置设置项：VPS 导出路径、导入目标文件夹、覆盖已存在卡片。

## 0.1.1 - 2026-12-07

- 新增 Canvas 画布右键菜单「插入视频卡片…」，可直接在当前画布插入。
- 插入弹窗底部新增常用平台列表与连通性检测：引擎版本检测、B站公开接口秒级检测、其余平台走 yt-dlp 探测，结果缓存到本地。
- 修复解析缓存写入时调用未定义 `saveSettings` 导致的报错；设置保存统一走 Obsidian `saveData`。
- 补充隐私与权限（网络 / 子进程 / cookies）说明。

## 0.1.0

- 首个版本：Markdown `vcard` 封面卡片、Obsidian 内播放、卡片右下角 yt-dlp 解析、空白卡片粘贴链接自动生成封面、Canvas 文件节点插入、编辑器右键菜单、设置页。
