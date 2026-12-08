'use strict';

const {
  Plugin,
  PluginSettingTab,
  Setting,
  Notice,
  Modal,
  requestUrl
} = require('obsidian');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const PLUGIN_ID = 'video-cards';
const CARD_FOLDER = '视频卡片';

/* 插件更新：下载直链写死，只替换程序文件，data.json 设置永远保留 */
const UPDATE = {
  repo: 'Like6666666666/video-cards',
  latest: '0.1.3',
  page: 'https://github.com/Like6666666666/video-cards/releases/latest',
  base: 'https://github.com/Like6666666666/video-cards/releases/download/{tag}/',
  files: ['main.js', 'manifest.json', 'styles.css'],
  interval: 24 * 60 * 60 * 1000
};

const DEFAULTS = {
  ytdlpPath: '',
  playMode: 'auto', // auto | iframe | video | external
  proxy: '',
  cookiesBrowser: '',
  cardWidth: 360,
  showParseButton: true,
  showDownloadButton: true,
  cache: {},
  platformHealth: {},
  engineInfo: null
};

/* ---------------- 平台目录（插入弹窗展示 + 连通性检测） ---------------- */

const PLATFORM_CATALOG = [
  { id: 'bilibili', name: 'B站', testUrl: 'https://www.bilibili.com/video/BV1uLCuzKEq5', need: '', note: '国内直连，封面走公开接口' },
  { id: 'youtube', name: 'YouTube', testUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', need: 'proxy', note: '国内通常需代理' },
  { id: 'acfun', name: 'AcFun', testUrl: '', need: '', note: 'yt-dlp 支持，贴具体视频链接解析' },
  { id: 'douyin', name: '抖音', testUrl: '', need: 'cookies', note: '风控较强，建议配置浏览器 cookies' },
  { id: 'x', name: 'X / Twitter', testUrl: '', need: 'cookies', note: '多数内容需登录 cookies' },
  { id: 'xiaohongshu', name: '小红书', testUrl: '', need: 'cookies', note: '需登录 cookies' },
  { id: 'instagram', name: 'Instagram', testUrl: '', need: 'cookies/proxy', note: '需登录或代理' },
  { id: 'facebook', name: 'Facebook', testUrl: '', need: 'cookies/proxy', note: '需登录或代理' },
  { id: 'tiktok', name: 'TikTok', testUrl: '', need: 'proxy', note: '部分地区需代理' },
  { id: 'vimeo', name: 'Vimeo', testUrl: '', need: '', note: 'yt-dlp 内核支持' },
  { id: 'twitch', name: 'Twitch', testUrl: '', need: '', note: '直播 / 剪辑 / 回放' },
  { id: 'soundcloud', name: 'SoundCloud', testUrl: '', need: '', note: '音频平台' }
];

/* ---------------- 纯函数工具 ---------------- */

function detectPlatform(url) {
  const u = String(url || '');
  let m;
  if ((m = u.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i))) {
    return { platform: 'bilibili', bvid: m[1], aid: '', ytId: '' };
  }
  if ((m = u.match(/bilibili\.com\/video\/av(\d+)/i))) {
    return { platform: 'bilibili', bvid: '', aid: m[1], ytId: '' };
  }
  if (/b23\.tv\//i.test(u)) return { platform: 'bilibili', bvid: '', aid: '', ytId: '', short: true };
  if ((m = u.match(/youtube\.com\/(?:watch\?.*v=|embed\/|shorts\/)([0-9A-Za-z_-]{11})/i))) {
    return { platform: 'youtube', bvid: '', aid: '', ytId: m[1] };
  }
  if ((m = u.match(/youtu\.be\/([0-9A-Za-z_-]{11})/i))) {
    return { platform: 'youtube', bvid: '', aid: '', ytId: m[1] };
  }
  if ((m = u.match(/acfun\.cn\/v\/(?:ac)?(\d+)/i))) {
    return { platform: 'acfun', bvid: '', aid: '', ytId: '', acId: m[1] };
  }
  if (/douyin\.com\/video\/|v\.douyin\.com\//i.test(u)) return { platform: 'douyin', bvid: '', aid: '', ytId: '' };
  if (/(?:x\.com|twitter\.com)\/[^/]+\/status\/\d+/i.test(u)) return { platform: 'x', bvid: '', aid: '', ytId: '' };
  if (/xiaohongshu\.com\/explore\//i.test(u)) return { platform: 'xiaohongshu', bvid: '', aid: '', ytId: '' };
  return { platform: 'generic', bvid: '', aid: '', ytId: '' };
}

function platformLabel(p) {
  return ({
    bilibili: 'B站', youtube: 'YouTube', acfun: 'AcFun', douyin: '抖音',
    x: 'X', xiaohongshu: '小红书', generic: '视频'
  })[p] || '视频';
}

function formatDuration(sec) {
  sec = Math.floor(Number(sec) || 0);
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function safeFileName(s) {
  return String(s || 'video')
    .replace(/[\\/:*?"<>|#^[\]]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 70) || 'video';
}

function parseVcardSource(source) {
  const meta = { url: '', title: '', cover: '', platform: '', duration: 0, uploader: '' };
  const lines = String(source || '').split(/\r?\n/);
  let bareUrl = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    // 裸链接优先，避免 https: 被误判成 key: value
    if (/^https?:\/\//i.test(line)) {
      if (!bareUrl) bareUrl = line;
      continue;
    }
    const kv = line.match(/^([a-zA-Z_]+)\s*:\s*(.*)$/);
    if (kv) {
      const k = kv[1].toLowerCase();
      const v = kv[2].trim();
      if (k === 'url') meta.url = v;
      else if (k === 'title') meta.title = v;
      else if (k === 'cover') meta.cover = v;
      else if (k === 'platform') meta.platform = v;
      else if (k === 'duration') meta.duration = Number(v) || 0;
      else if (k === 'uploader' || k === 'author') meta.uploader = v;
    } else if (/^https?:\/\//i.test(line) && !bareUrl) {
      bareUrl = line;
    }
  }
  if (!meta.url && bareUrl) meta.url = bareUrl;
  return meta;
}

function buildEmbed(meta) {
  const p = meta.platform || detectPlatform(meta.url).platform;
  if (p === 'bilibili') {
    if (meta.bvid) {
      return { type: 'iframe', src: `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(meta.bvid)}&autoplay=1&high_quality=1&danmaku=0` };
    }
    if (meta.aid) {
      return { type: 'iframe', src: `https://player.bilibili.com/player.html?aid=${encodeURIComponent(meta.aid)}&autoplay=1&high_quality=1&danmaku=0` };
    }
  }
  if (p === 'youtube' && meta.ytId) {
    return { type: 'iframe', src: `https://www.youtube.com/embed/${encodeURIComponent(meta.ytId)}?autoplay=1&rel=0` };
  }
  return null;
}

function guessCover(meta) {
  if (meta.cover) return meta.cover;
  if (meta.platform === 'youtube' && meta.ytId) {
    return `https://img.youtube.com/vi/${meta.ytId}/hqdefault.jpg`;
  }
  return '';
}

function pickDirectUrl(info) {
  const fmts = (info && info.formats) || [];
  const progressive = fmts
    .filter((f) => f.url && f.vcodec && f.vcodec !== 'none' && f.acodec && f.acodec !== 'none' && (f.ext === 'mp4' || /mp4/i.test(f.container || '')))
    .sort((a, b) => (b.height || 0) - (a.height || 0));
  if (progressive[0]) return progressive[0].url;
  const anyVideo = fmts.find((f) => f.url && f.vcodec && f.vcodec !== 'none' && /mp4|m4v/i.test(f.ext || ''));
  if (anyVideo) return anyVideo.url;
  return info.url || '';
}

function extractFirstUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s<>"'`）)】\]]+/i);
  return m ? m[0] : '';
}

/* ---------------- 播放 Modal ---------------- */

class PlayerModal extends Modal {
  constructor(app, meta, plugin) {
    super(app);
    this.meta = meta;
    this.plugin = plugin;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.addClass('vc-player-wrap');
    const m = this.meta;
    contentEl.createEl('h2', { text: m.title || m.url || '视频播放', cls: 'vc-player-title' });

    const embed = buildEmbed(m);
    const mode = this.plugin.settings.playMode || 'auto';
    let kind = 'fallback';
    if (mode === 'iframe') kind = embed ? 'iframe' : (m.directUrl ? 'video' : 'fallback');
    else if (mode === 'video') kind = m.directUrl ? 'video' : (embed ? 'iframe' : 'fallback');
    else kind = embed ? 'iframe' : (m.directUrl ? 'video' : 'fallback');

    if (kind === 'iframe' && embed) {
      contentEl.createEl('iframe', {
        cls: 'vc-player-frame',
        attr: {
          src: embed.src,
          allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture',
          allowfullscreen: 'true',
          frameborder: '0'
        }
      });
    } else if (kind === 'video' && m.directUrl) {
      contentEl.createEl('video', {
        cls: 'vc-player-video',
        attr: { controls: 'true', autoplay: 'true', src: m.directUrl }
      });
    } else {
      const box = contentEl.createDiv({ cls: 'vc-player-fallback' });
      const cover = guessCover(m);
      if (cover) {
        box.createEl('img', { attr: { src: cover, referrerpolicy: 'no-referrer', alt: m.title || 'cover' } });
      }
      box.createEl('p', { text: '该平台暂不支持在 Obsidian 内直接嵌入播放，可在浏览器中打开，或先点卡片右下角「解析」获取直链。' });
    }

    const actions = contentEl.createDiv({ cls: 'vc-player-actions' });
    const openBtn = actions.createEl('button', { text: '在浏览器打开', cls: 'mod-cta' });
    openBtn.addEventListener('click', () => {
      if (m.url) window.open(m.url, '_blank');
    });
    const copyBtn = actions.createEl('button', { text: '复制链接' });
    copyBtn.addEventListener('click', async () => {
      try {
        const { clipboard } = require('electron');
        clipboard.writeText(m.url || '');
        new Notice('链接已复制');
      } catch (e) {
        new Notice('复制失败：' + e.message);
      }
    });
    const crawl = this.plugin.app.plugins.plugins['video-crawl'];
    if (this.plugin.settings.showDownloadButton !== false && crawl && typeof crawl.start === 'function') {
      const dlBtn = actions.createEl('button', { text: '用视频抓取插件下载' });
      dlBtn.addEventListener('click', () => {
        this.close();
        crawl.start(m.url).catch((e) => new Notice('调用下载插件失败：' + e.message, 8000));
      });
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

/* ---------------- 输入链接 Modal ---------------- */

class UrlInputModal extends Modal {
  constructor(app, plugin, onSubmit, initial) {
    super(app);
    this.plugin = plugin;
    this.onSubmit = onSubmit;
    this.initial = initial || '';
    this.done = false;
    this.listEl = null;
    this.engineEl = null;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.createEl('h2', { text: '插入视频卡片' });
    contentEl.createEl('p', { text: '粘贴视频链接（B站 / YouTube / AcFun / 抖音 / X 等），确定后自动解析封面并插入卡片。', cls: 'vc-modal-hint' });
    this.input = contentEl.createEl('input', {
      cls: 'vc-url-input',
      attr: { placeholder: 'https://www.bilibili.com/video/BV...', value: this.initial }
    });
    const row = contentEl.createDiv({ cls: 'vc-modal-row' });
    const clipBtn = row.createEl('button', { text: '从剪贴板读取' });
    clipBtn.addEventListener('click', () => {
      try {
        const { clipboard } = require('electron');
        const t = extractFirstUrl(clipboard.readText());
        if (t) { this.input.value = t; this.input.focus(); }
        else new Notice('剪贴板里没有视频链接');
      } catch (e) { new Notice('读取剪贴板失败：' + e.message); }
    });
    const cancelBtn = row.createEl('button', { text: '取消' });
    cancelBtn.addEventListener('click', () => this.close());
    const okBtn = row.createEl('button', { text: '生成卡片', cls: 'mod-cta' });
    const submit = () => {
      const url = extractFirstUrl(this.input.value);
      if (!url) { new Notice('请输入有效的 http(s) 视频链接'); return; }
      this.done = true;
      this.close();
      this.onSubmit(url);
    };
    okBtn.addEventListener('click', submit);
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
    });

    this.buildPlatformPanel(contentEl);

    setTimeout(() => { this.input.focus(); this.input.select(); }, 30);
  }

  buildPlatformPanel(contentEl) {
    const panel = contentEl.createDiv({ cls: 'vc-platform-panel' });
    panel.createEl('div', { cls: 'vc-platform-title', text: '支持平台 · 解析连通性检测（yt-dlp 内核，支持 1700+ 站点）' });
    this.engineEl = panel.createDiv({ cls: 'vc-platform-engine', text: '引擎状态：检测中…' });
    this.listEl = panel.createDiv({ cls: 'vc-platform-list' });
    this.renderPlatformList();
    const btnRow = panel.createDiv({ cls: 'vc-platform-btnrow' });
    const detectAll = btnRow.createEl('button', { text: '检测全部平台', cls: 'mod-cta' });
    detectAll.addEventListener('click', () => this.detectAll(detectAll));
    const refreshEngine = btnRow.createEl('button', { text: '检测引擎' });
    refreshEngine.addEventListener('click', () => this.detectEngine());
    this.detectEngine();
  }

  renderPlatformList() {
    if (!this.listEl) return;
    this.listEl.empty();
    const health = (this.plugin.settings && this.plugin.settings.platformHealth) || {};
    for (const p of PLATFORM_CATALOG) {
      const row = this.listEl.createDiv({ cls: 'vc-platform-row' });
      row.createSpan({ cls: 'vc-platform-name', text: p.name });
      const status = row.createSpan({ cls: 'vc-platform-status' });
      const h = health[p.id];
      if (!p.testUrl) {
        status.setText('内核支持 · 贴链接解析');
        status.addClass('vc-ps-supported');
      } else if (h) {
        if (h.ok) {
          status.setText(`✓ 可解析${h.ms ? ' · ' + h.ms + 'ms' : ''}${h.title ? ' · ' + String(h.title).slice(0, 16) : ''}`);
          status.addClass('vc-ps-ok');
        } else {
          status.setText('✗ ' + String(h.error || '失败').slice(0, 46));
          status.addClass('vc-ps-err');
        }
      } else {
        status.setText('未检测');
        status.addClass('vc-ps-idle');
      }
      if (p.note) row.createSpan({ cls: 'vc-platform-note', text: p.note });
      if (p.testUrl) {
        const one = row.createEl('button', { cls: 'vc-platform-one', text: '检测' });
        one.addEventListener('click', () => this.detectOne(p, one));
      }
    }
  }

  async detectEngine() {
    if (!this.engineEl) return;
    this.engineEl.setText('引擎状态：检测中…');
    const info = await this.plugin.detectEngine();
    this.plugin.settings.engineInfo = info;
    await this.plugin.saveSettings();
    if (info && info.ok) {
      this.engineEl.setText(`引擎就绪：yt-dlp ${info.version || ''} · 支持 ${info.extractors || '?'} 个提取器`);
      this.engineEl.removeClass('vc-ps-err');
      this.engineEl.addClass('vc-ps-ok');
    } else {
      this.engineEl.setText('引擎不可用：' + ((info && info.error) || '未找到 yt-dlp，可在设置里指定路径'));
      this.engineEl.addClass('vc-ps-err');
    }
  }

  async detectOne(p, btn) {
    if (btn) { btn.disabled = true; btn.setText('…'); }
    const t0 = Date.now();
    const r = await this.plugin.probePlatform(p);
    r.ms = Date.now() - t0;
    this.plugin.settings.platformHealth[p.id] = r;
    await this.plugin.saveSettings();
    this.renderPlatformList();
  }

  async detectAll(btn) {
    if (btn) { btn.disabled = true; btn.setText('检测中…'); }
    for (const p of PLATFORM_CATALOG) {
      if (!p.testUrl) continue;
      await this.detectOne(p);
    }
    if (btn) { btn.disabled = false; btn.setText('重新检测'); }
    new Notice('平台检测完成（需登录/代理的平台请先在设置配置）');
  }

  onClose() {
    if (!this.done && this.onSubmit) this.onSubmit(null);
    this.contentEl.empty();
  }
}

/* ---------------- 设置页 ---------------- */

class VideoCardsSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl('h2', { text: '视频卡片设置' });

    new Setting(containerEl)
      .setName('yt-dlp 可执行文件路径')
      .setDesc('留空则自动探测：优先复用「视频抓取 video-crawl」插件自带的 bin/yt-dlp，其次系统 PATH。')
      .addText((t) => t.setValue(this.plugin.settings.ytdlpPath).onChange(async (v) => {
        this.plugin.settings.ytdlpPath = v.trim();
        await this.plugin.saveSettings();
      }))
      .addButton((b) => b.setButtonText('检测').onClick(async () => {
        const bin = this.plugin.findYtdlp();
        try {
          const { spawnSync } = require('child_process');
          const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
          if (r.status === 0) new Notice(`yt-dlp 可用：${bin}（${r.stdout.trim()}）`);
          else new Notice(`yt-dlp 不可用：${r.stderr || r.error || '退出码 ' + r.status}`, 8000);
        } catch (e) {
          new Notice('检测失败：' + e.message, 8000);
        }
      }));

    new Setting(containerEl)
      .setName('默认播放方式')
      .setDesc('自动：优先平台内嵌播放器，其次 yt-dlp 直链，最后外部浏览器。')
      .addDropdown((d) => d
        .addOption('auto', '自动（推荐）')
        .addOption('iframe', '平台内嵌 iframe')
        .addOption('video', 'yt-dlp 直链 <video>')
        .addOption('external', '仅外部浏览器')
        .setValue(this.plugin.settings.playMode)
        .onChange(async (v) => { this.plugin.settings.playMode = v; await this.plugin.saveSettings(); }));

    new Setting(containerEl)
      .setName('解析代理')
      .setDesc('例如 http://127.0.0.1:7897；留空则跟随「视频抓取」插件的代理设置。')
      .addText((t) => t.setValue(this.plugin.settings.proxy).onChange(async (v) => {
        this.plugin.settings.proxy = v.trim();
        await this.plugin.saveSettings();
      }));

    new Setting(containerEl)
      .setName('浏览器 Cookies')
      .setDesc('yt-dlp 解析时使用，如 chrome / safari / edge / firefox；留空则跟随「视频抓取」插件。')
      .addText((t) => t.setValue(this.plugin.settings.cookiesBrowser).onChange(async (v) => {
        this.plugin.settings.cookiesBrowser = v.trim().toLowerCase();
        await this.plugin.saveSettings();
      }));

    new Setting(containerEl)
      .setName('卡片宽度')
      .addSlider((s) => s.setLimits(280, 520, 10).setValue(this.plugin.settings.cardWidth).setDynamicTooltip()
        .onChange(async (v) => { this.plugin.settings.cardWidth = v; await this.plugin.saveSettings(); }));

    new Setting(containerEl)
      .setName('显示右下角「解析」按钮')
      .addToggle((t) => t.setValue(this.plugin.settings.showParseButton).onChange(async (v) => {
        this.plugin.settings.showParseButton = v;
        await this.plugin.saveSettings();
      }));

    new Setting(containerEl)
      .setName('显示「下载」按钮（复用视频抓取插件）')
      .addToggle((t) => t.setValue(this.plugin.settings.showDownloadButton).onChange(async (v) => {
        this.plugin.settings.showDownloadButton = v;
        await this.plugin.saveSettings();
      }));

    const cacheCount = Object.keys(this.plugin.settings.cache || {}).length;
    new Setting(containerEl)
      .setName('封面 / 元数据缓存')
      .setDesc(`已缓存 ${cacheCount} 条解析结果，清除后下次渲染会重新解析。`)
      .addButton((b) => b.setButtonText('清除缓存').onClick(async () => {
        this.plugin.settings.cache = {};
        await this.plugin.saveSettings();
        new Notice('缓存已清除');
        this.display();
      }));

    containerEl.createEl('h3', { text: '版本与更新' });
    new Setting(containerEl)
      .setName('当前版本')
      .setDesc(`v${this.plugin.pluginVersion()} · 下载直链已写在插件内；更新只替换 main.js / manifest.json / styles.css，卡片与插件设置（data.json）不会丢失。`)
      .addButton((b) => b.setButtonText('检查更新').onClick(async () => {
        await this.plugin.checkUpdate(true);
        this.display();
      }));

    const info = this.plugin.updateInfo;
    if (info && info.newer) {
      new Setting(containerEl)
        .setName(`发现新版本 v${info.tag}`)
        .setDesc((info.notes ? info.notes + '\n' : '') + '更新前会自动备份 data.json，更新后重新启用插件即可。')
        .addButton((b) => b.setButtonText('立即更新').setCta().onClick(async () => {
          await this.plugin.installUpdate();
          this.display();
        }))
        .addButton((b) => b.setButtonText('打开发布页').onClick(() => {
          window.open(info.page, '_blank');
        }));
    }

    containerEl.createEl('h3', { text: '使用方法' });
    const help = containerEl.createDiv({ cls: 'vc-setting-note' });
    help.innerHTML = [
      '1. 命令面板执行「插入视频卡片」，或点左侧 ribbon 播放图标，粘贴链接即可在光标处生成卡片。',
      '2. 也可在 Markdown 中手写代码块：<code>```vcard</code> 后写 <code>url: 视频链接</code>，支持 title / cover / duration / uploader 字段。',
      '3. 卡片在阅读视图与实时预览中渲染；点击封面在 Obsidian 内播放。',
      '4. 卡片右下角「解析」调用 yt-dlp 抓取标题、封面、时长与直链；下载功能复用已安装的「视频抓取 video-crawl」插件。',
      '5. 打开一个 Canvas 画布后执行「在当前画布插入视频卡片」，会生成卡片笔记并作为文件节点放入画布。',
      '6. 支持 B站、YouTube、AcFun、抖音、X、小红书等；部分平台（如 YouTube 高清、X）需要在上方配置 cookies / 代理。'
    ].join('<br>');
  }
}

/* ---------------- 主插件 ---------------- */

module.exports = class VideoCardsPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.settings.cache = this.settings.cache || {};
    this.settings.platformHealth = this.settings.platformHealth || {};
    if (!this.settings.engineInfo) this.settings.engineInfo = null;
    this.sibling = this.readSiblingCrawlConfig();
    this.pluginDir = path.join(this.vaultBase(), '.obsidian', 'plugins', PLUGIN_ID);
    this.updateInfo = null;

    this.registerMarkdownCodeBlockProcessor('vcard', (source, el) => {
      this.renderCard(source, el);
    });

    this.addRibbonIcon('play', '插入视频卡片', () => this.openInsertModal());

    this.addCommand({
      id: 'vc-insert',
      name: '插入视频卡片（输入或选中链接）',
      editorCallback: (editor) => this.insertFromEditor(editor)
    });
    this.addCommand({
      id: 'vc-insert-clipboard',
      name: '从剪贴板插入视频卡片',
      callback: () => this.insertFromClipboard()
    });
    this.addCommand({
      id: 'vc-canvas-insert',
      name: '在当前画布插入视频卡片',
      callback: () => this.canvasInsert()
    });

    // 编辑器右键菜单：选中链接可直接转卡片，未选中则弹窗粘贴链接
    this.registerEvent(
      this.app.workspace.on('editor-menu', (menu, editor) => {
        const selected = editor.getSelection ? editor.getSelection() : '';
        const hasUrl = !!extractFirstUrl(selected);
        menu.addItem((item) => {
          item
            .setTitle(hasUrl ? '将选中链接转为视频卡片' : '插入视频卡片…')
            .setIcon('play')
            .onClick(() => this.insertFromEditor(editor));
        });
      })
    );

    // Canvas 画布右键菜单：在当前画布插入视频卡片
    this.registerEvent(
      this.app.workspace.on('canvas-menu', (menu, canvas) => {
        menu.addItem((item) => {
          item
            .setTitle('插入视频卡片…')
            .setIcon('play')
            .onClick(() => this.canvasInsert(canvas));
        });
      })
    );

    this.addSettingTab(new VideoCardsSettingTab(this.app, this));

    this.addCommand({
      id: 'vc-check-update',
      name: '检查插件更新',
      callback: () => this.checkUpdate(true)
    });

    // 每天最多静默检查一次；只提示，不自动替换，装不装由用户决定
    if (!this.settings.lastUpdateCheck || Date.now() - this.settings.lastUpdateCheck > UPDATE.interval) {
      this.settings.lastUpdateCheck = Date.now();
      this.saveSettings();
      setTimeout(async () => {
        const info = await this.checkUpdate(false);
        if (info && info.newer) new Notice(`视频卡片有新版本 v${info.tag}（当前 v${this.pluginVersion()}），可在设置里一键更新`, 9000);
      }, 3000);
    }
  }

  pluginVersion() {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.pluginDir, 'manifest.json'), 'utf8')).version || UPDATE.latest;
    } catch (e) {
      return UPDATE.latest;
    }
  }

  static cmpVer(a, b) {
    const pa = String(a || '').match(/(\d+)\.(\d+)\.(\d+)/);
    const pb = String(b || '').match(/(\d+)\.(\d+)\.(\d+)/);
    if (!pa || !pb) return 0;
    for (let i = 1; i <= 3; i++) {
      if (+pa[i] !== +pb[i]) return +pa[i] > +pb[i] ? 1 : -1;
    }
    return 0;
  }

  async checkUpdate(manual) {
    try {
      const res = await requestUrl({
        url: `https://api.github.com/repos/${UPDATE.repo}/releases/latest`,
        headers: { Accept: 'application/vnd.github+json' }
      });
      const j = res.json || JSON.parse(res.text);
      const tag = String(j.tag_name || '').replace(/^v/i, '');
      const cur = this.pluginVersion();
      if (!tag) throw new Error('版本号缺失');
      this.updateInfo = {
        tag,
        current: cur,
        newer: VideoCardsPlugin.cmpVer(tag, cur) > 0,
        notes: String(j.body || '').slice(0, 400),
        page: j.html_url || UPDATE.page
      };
      if (manual) {
        new Notice(this.updateInfo.newer
          ? `发现新版本 v${tag}（当前 v${cur}），可在设置里更新`
          : `已是最新版本 v${cur}`);
      }
    } catch (e) {
      this.updateInfo = null;
      if (manual) new Notice('检查更新失败：' + e.message, 8000);
    }
    return this.updateInfo;
  }

  async installUpdate() {
    const info = this.updateInfo;
    if (!info || !info.newer) {
      new Notice('没有可安装的新版本');
      return;
    }
    const dir = this.pluginDir;
    // 先备份插件设置，更新只覆盖程序文件
    let backup = '';
    try {
      const dataFile = path.join(dir, 'data.json');
      if (fs.existsSync(dataFile)) {
        backup = path.join(dir, `data.json.bak-${Date.now()}`);
        fs.copyFileSync(dataFile, backup);
      }
    } catch (e) { /* 备份失败不阻塞更新 */ }
    try {
      const base = UPDATE.base.replace('{tag}', info.tag);
      for (const f of UPDATE.files) {
        const res = await requestUrl({ url: base + f });
        fs.writeFileSync(path.join(dir, f), Buffer.from(res.arrayBuffer));
      }
      new Notice(
        `已更新到 v${info.tag}。请在「设置 → 第三方插件」里关闭再启用视频卡片，或重启 Obsidian。` +
        (backup ? `\n原设置已备份为 ${path.basename(backup)}` : '') +
        '\n卡片与解析缓存不会丢失。',
        12000
      );
      this.updateInfo = null;
    } catch (e) {
      new Notice('更新失败：' + e.message + '（可稍后重试，现有版本不受影响）', 10000);
    }
  }

  onunload() {}

  async saveSettings() {
    await this.saveData(this.settings);
  }

  vaultBase() {
    const a = this.app.vault.adapter;
    return (a.getBasePath ? a.getBasePath() : a.basePath) || this.app.vault.getRoot().path;
  }

  readSiblingCrawlConfig() {
    try {
      const p = path.join(this.vaultBase(), '.obsidian', 'plugins', 'video-crawl', 'data.json');
      if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch (e) { /* ignore */ }
    return {};
  }

  effectiveProxy() {
    return (this.settings.proxy || '').trim() || (this.sibling.proxy || '').trim() || '';
  }

  effectiveCookies() {
    return (this.settings.cookiesBrowser || '').trim() || (this.sibling.cookiesBrowser || '').trim() || '';
  }

  findYtdlp() {
    if (this.settings.ytdlpPath && fs.existsSync(this.settings.ytdlpPath)) return this.settings.ytdlpPath;
    const candidates = [
      path.join(this.vaultBase(), '.obsidian', 'plugins', 'video-crawl', 'bin', 'yt-dlp'),
      path.join(this.pluginDir, 'bin', 'yt-dlp'),
      '/opt/homebrew/bin/yt-dlp',
      '/usr/local/bin/yt-dlp',
      '/usr/bin/yt-dlp'
    ];
    for (const p of candidates) {
      try { if (fs.existsSync(p)) return p; } catch (e) { /* ignore */ }
    }
    return 'yt-dlp';
  }

  runYtdlpJson(url) {
    return new Promise((resolve, reject) => {
      const bin = this.findYtdlp();
      const args = ['-J', '--no-warnings', '--no-playlist', '--socket-timeout', '20', '--encoding', 'utf-8'];
      const proxy = this.effectiveProxy();
      const cookies = this.effectiveCookies();
      if (proxy) args.push('--proxy', proxy);
      if (cookies) args.push('--cookies-from-browser', cookies);
      args.push(url);
      let child;
      try {
        child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        return reject(new Error('无法启动 yt-dlp：' + e.message));
      }
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => { out += d.toString(); });
      child.stderr.on('data', (d) => { err += d.toString(); });
      child.on('error', (e) => reject(new Error('yt-dlp 启动失败：' + e.message)));
      child.on('close', (code) => {
        if (code !== 0) {
          return reject(new Error((err || out || `yt-dlp 退出码 ${code}`).slice(-500)));
        }
        try { resolve(JSON.parse(out)); }
        catch (e) { reject(new Error('解析 yt-dlp 输出失败')); }
      });
    });
  }

  // 带超时的轻量探测，用于插入弹窗的平台连通性检测（不写缓存、不下载）
  runYtdlpProbe(url, timeoutMs) {
    timeoutMs = timeoutMs || 60000;
    return new Promise((resolve) => {
      const bin = this.findYtdlp();
      const args = ['-J', '--no-warnings', '--no-playlist', '--socket-timeout', '15', '--encoding', 'utf-8'];
      const proxy = this.effectiveProxy();
      const cookies = this.effectiveCookies();
      if (proxy) args.push('--proxy', proxy);
      if (cookies) args.push('--cookies-from-browser', cookies);
      args.push(url);
      let child;
      try { child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { return resolve({ ok: false, error: '无法启动 yt-dlp：' + e.message }); }
      let out = '', err = '', done = false;
      const finish = (r) => { if (done) return; done = true; clearTimeout(timer); resolve(r); };
      const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) {} finish({ ok: false, error: '检测超时（可能需要代理或 cookies）' }); }, timeoutMs);
      child.stdout.on('data', (d) => { out += d.toString(); });
      child.stderr.on('data', (d) => { err += d.toString(); });
      child.on('error', (e) => finish({ ok: false, error: e.message }));
      child.on('close', (code) => {
        if (code !== 0) return finish({ ok: false, error: (err || out || ('退出码 ' + code)).slice(-220) });
        try { const info = JSON.parse(out); finish({ ok: true, title: info.title || '', duration: info.duration || 0 }); }
        catch (e) { finish({ ok: false, error: '输出解析失败' }); }
      });
    });
  }

  // 异步检测引擎版本，避免 spawnSync 阻塞 Obsidian 主线程；不重复跑 --list-extractors（冷启动较慢）
  detectEngine() {
    return new Promise((resolve) => {
      const bin = this.findYtdlp();
      let child;
      try { child = spawn(bin, ['--version'], { stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { return resolve({ ok: false, error: '无法启动 yt-dlp：' + e.message }); }
      let out = '', err = '', done = false;
      const finish = (r) => { if (done) return; done = true; clearTimeout(timer); resolve(r); };
      const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) {} finish({ ok: false, error: '引擎检测超时（yt-dlp 启动较慢，可在设置里指定系统 yt-dlp）' }); }, 60000);
      child.stdout.on('data', (d) => { out += d.toString(); });
      child.stderr.on('data', (d) => { err += d.toString(); });
      child.on('error', (e) => finish({ ok: false, error: e.message }));
      child.on('close', (code) => {
        if (code !== 0) return finish({ ok: false, error: (err || 'yt-dlp 不可用').slice(-160) });
        const version = (out || '').trim();
        const extractors = (this.settings.engineInfo && this.settings.engineInfo.extractors) || null;
        finish({ ok: true, version, extractors });
      });
    });
  }

  // 平台连通性检测：B站优先走公开接口（秒级、不依赖 yt-dlp 冷启动），其余走 yt-dlp -J
  async probePlatform(p) {
    if (p.id === 'bilibili') {
      const info = detectPlatform(p.testUrl);
      if (info && info.bvid) {
        try {
          const r = await requestUrl({
            url: `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(info.bvid)}`,
            method: 'GET',
            headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36', Referer: 'https://www.bilibili.com/' }
          });
          if (r.json && r.json.code === 0 && r.json.data) {
            return { ok: true, title: r.json.data.title || '', via: 'api' };
          }
          return { ok: false, error: 'B站接口返回 code=' + (r.json && r.json.code) };
        } catch (e) {
          return { ok: false, error: 'B站接口请求失败：' + e.message };
        }
      }
    }
    return this.runYtdlpProbe(p.testUrl, 60000);
  }

  async resolveMeta(url, opts) {
    opts = opts || {};
    const meta = Object.assign({ url, title: '', cover: '', platform: '', duration: 0, uploader: '', bvid: '', aid: '', ytId: '', directUrl: '' }, detectPlatform(url));
    const cached = this.settings.cache[url];
    if (cached) Object.assign(meta, cached);

    // 1) 平台公开接口快速取封面/标题
    if (!opts.forceYtdlp) {
      try {
        if (meta.platform === 'bilibili' && (meta.bvid || meta.aid)) {
          const q = meta.bvid ? `bvid=${encodeURIComponent(meta.bvid)}` : `aid=${encodeURIComponent(meta.aid)}`;
          const r = await requestUrl({
            url: `https://api.bilibili.com/x/web-interface/view?${q}`,
            method: 'GET',
            headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36', Referer: 'https://www.bilibili.com/' }
          });
          const j = r.json;
          if (j && j.code === 0 && j.data) {
            const d = j.data;
            meta.title = d.title || meta.title;
            meta.cover = d.pic || meta.cover;
            meta.duration = d.duration || meta.duration;
            meta.uploader = (d.owner && d.owner.name) || meta.uploader;
            meta.bvid = d.bvid || meta.bvid;
            meta.aid = String(d.aid || meta.aid);
          }
        } else if (meta.platform === 'youtube' && meta.ytId) {
          meta.cover = meta.cover || `https://img.youtube.com/vi/${meta.ytId}/hqdefault.jpg`;
          try {
            const o = await requestUrl({ url: `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, method: 'GET' });
            if (o.json) {
              meta.title = o.json.title || meta.title;
              meta.uploader = o.json.author_name || meta.uploader;
            }
          } catch (e) { /* oembed 失败不阻塞 */ }
        }
      } catch (e) { /* 快速接口失败则走 yt-dlp */ }
    }

    // 2) yt-dlp 兜底 / 强制解析（skipYtdlp 用于渲染时的静默快速补全）
    const needYtdlp = opts.forceYtdlp ? true : (!opts.skipYtdlp && (!meta.cover || !meta.title));
    if (needYtdlp) {
      const info = await this.runYtdlpJson(url);
      if (info) {
        meta.title = info.title || meta.title;
        meta.cover = info.thumbnail || meta.cover;
        meta.duration = info.duration || meta.duration;
        meta.uploader = info.uploader || info.channel || meta.uploader;
        meta.platform = info.extractor_key ? info.extractor_key.toLowerCase() : meta.platform;
        meta.directUrl = pickDirectUrl(info);
        if (info.id && meta.platform === 'youtube') meta.ytId = info.id;
        if (info.id && meta.platform === 'bilibili') {
          if (/^BV/i.test(info.id)) meta.bvid = info.id;
          else meta.aid = info.id;
        }
      }
    }

    this.settings.cache[url] = {
      title: meta.title, cover: meta.cover, platform: meta.platform,
      duration: meta.duration, uploader: meta.uploader,
      bvid: meta.bvid, aid: meta.aid, ytId: meta.ytId, directUrl: meta.directUrl, ts: Date.now()
    };
    await this.saveSettings();
    return meta;
  }

  /* ---------- Markdown 卡片渲染 ---------- */

  renderCard(source, el) {
    const parsed = parseVcardSource(source);
    if (!parsed.url) {
      el.createEl('div', { cls: 'vc-status vc-err', text: '视频卡片缺少 url 字段' });
      return;
    }
    const detected = detectPlatform(parsed.url);
    const meta = Object.assign({ url: parsed.url }, detected);
    for (const k of ['title', 'cover', 'platform', 'duration', 'uploader']) {
      if (parsed[k]) meta[k] = parsed[k];
    }
    const cached = this.settings.cache[parsed.url];
    if (cached) Object.assign(meta, cached);
    if (!meta.platform) meta.platform = detected.platform;

    const width = this.settings.cardWidth || 360;
    const card = el.createDiv({ cls: 'vc-card' });
    card.style.setProperty('--vc-card-width', `${width}px`);

    const cover = card.createDiv({ cls: 'vc-cover' });
    const imgWrap = cover.createDiv();
    let img = null;
    const coverUrl = guessCover(meta);
    if (coverUrl) {
      img = imgWrap.createEl('img', { attr: { src: coverUrl, referrerpolicy: 'no-referrer', alt: meta.title || 'cover' } });
      img.addEventListener('error', () => { img.remove(); renderFallback(); });
    }
    const renderFallback = () => {
      if (cover.querySelector('.vc-cover-fallback')) return;
      const fb = cover.createDiv({ cls: 'vc-cover-fallback' });
      fb.textContent = platformLabel(meta.platform).slice(0, 2);
    };
    if (!coverUrl) renderFallback();

    cover.createDiv({ cls: 'vc-play', text: '▶' });
    cover.createDiv({ cls: 'vc-badge-platform', text: platformLabel(meta.platform) });
    if (meta.duration) cover.createDiv({ cls: 'vc-badge-duration', text: formatDuration(meta.duration) });

    let parseBtn = null;
    if (this.settings.showParseButton !== false) {
      parseBtn = cover.createEl('button', { cls: 'vc-parse-btn', text: '⤓ 解析' });
      parseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.onParseClick(card, meta, parseBtn, statusEl, cover, imgWrap, renderFallback);
      });
    }

    cover.addEventListener('click', () => this.openPlayer(meta));

    const body = card.createDiv({ cls: 'vc-body' });
    const titleEl = body.createDiv({ cls: 'vc-title', text: meta.title || parsed.url });
    titleEl.addEventListener('click', () => this.openPlayer(meta));
    const metaLine = body.createDiv({ cls: 'vc-meta' });
    if (meta.uploader) metaLine.createSpan({ text: meta.uploader });
    if (meta.duration) metaLine.createSpan({ text: formatDuration(meta.duration) });
    const link = metaLine.createEl('a', { text: '原链接', attr: { href: meta.url, target: '_blank', rel: 'noopener' } });
    link.addEventListener('click', (e) => e.stopPropagation());
    const statusEl = body.createDiv({ cls: 'vc-status' });

    // 静默补全快速平台元数据（不跑 yt-dlp）
    if ((!meta.cover || !meta.title) && !this._silentLoading?.[meta.url]) {
      this.silentEnrich(meta, { img, imgWrap, renderFallback, titleEl, metaLine, statusEl, cover });
    }
  }

  async silentEnrich(meta, refs) {
    this._silentLoading = this._silentLoading || {};
    this._silentLoading[meta.url] = true;
    try {
      const enriched = await this.resolveMeta(meta.url, { skipYtdlp: true });
      if (enriched.cover && refs.img) {
        refs.img.src = enriched.cover;
      } else if (enriched.cover && !refs.img) {
        const img = refs.imgWrap.createEl('img', { attr: { src: enriched.cover, referrerpolicy: 'no-referrer' } });
        img.addEventListener('error', () => { img.remove(); refs.renderFallback(); });
      }
      if (enriched.title) refs.titleEl.setText(enriched.title);
      if (enriched.duration) {
        const dur = refs.cover.querySelector('.vc-badge-duration');
        if (!dur) refs.cover.createDiv({ cls: 'vc-badge-duration', text: formatDuration(enriched.duration) });
        else dur.setText(formatDuration(enriched.duration));
      }
    } catch (e) { /* 静默失败，等用户点解析 */ }
    finally { this._silentLoading[meta.url] = false; }
  }

  async onParseClick(card, meta, btn, statusEl, cover, imgWrap, renderFallback) {
    if (btn.disabled) return;
    btn.disabled = true;
    btn.innerHTML = '<span class="vc-spin"></span> 解析中';
    statusEl.className = 'vc-status';
    statusEl.setText('正在调用 yt-dlp 解析，请稍候…');
    try {
      const enriched = await this.resolveMeta(meta.url, { forceYtdlp: true });
      Object.assign(meta, enriched);
      // 更新封面
      if (enriched.cover) {
        const oldImg = cover.querySelector('img');
        if (oldImg) oldImg.src = enriched.cover;
        else {
          const img = imgWrap.createEl('img', { attr: { src: enriched.cover, referrerpolicy: 'no-referrer' } });
          img.addEventListener('error', () => { img.remove(); renderFallback(); });
        }
        const fb = cover.querySelector('.vc-cover-fallback');
        if (fb) fb.remove();
      }
      if (enriched.title) { const t = card.querySelector('.vc-title'); if (t) t.textContent = enriched.title; }
      if (enriched.duration) {
        let dur = cover.querySelector('.vc-badge-duration');
        if (!dur) dur = cover.createDiv({ cls: 'vc-badge-duration' });
        dur.setText(formatDuration(enriched.duration));
      }
      statusEl.className = 'vc-status vc-ok';
      statusEl.setText(`解析成功：${enriched.uploader || platformLabel(enriched.platform)} · ${formatDuration(enriched.duration) || '时长未知'}，点击封面播放`);
      new Notice('视频解析成功');
    } catch (e) {
      statusEl.className = 'vc-status vc-err';
      statusEl.setText('解析失败：' + String(e.message || e).slice(0, 160));
      new Notice('解析失败：' + String(e.message || e).slice(0, 120), 9000);
    } finally {
      btn.disabled = false;
      btn.textContent = '⤓ 解析';
    }
  }

  openPlayer(meta) {
    new PlayerModal(this.app, meta, this).open();
  }

  /* ---------- 插入卡片 ---------- */

  openInsertModal(initial) {
    return new Promise((resolve) => {
      new UrlInputModal(this.app, this, (url) => resolve(url), initial).open();
    });
  }

  async insertFromEditor(editor) {
    let url = extractFirstUrl(editor.getSelection());
    if (!url) url = await this.openInsertModal();
    if (!url) return;
    await this.insertCardAt(editor, url);
  }

  async insertFromClipboard() {
    let url = '';
    try {
      const { clipboard } = require('electron');
      url = extractFirstUrl(clipboard.readText());
    } catch (e) { /* ignore */ }
    if (!url) url = await this.openInsertModal();
    if (!url) return;
    const editor = this.app.workspace.activeEditor && this.app.workspace.activeEditor.editor;
    if (!editor) {
      new Notice('请先打开一个 Markdown 笔记，再插入卡片');
      return;
    }
    await this.insertCardAt(editor, url);
  }

  buildCardMarkdown(meta) {
    const fence = '```';
    const lines = [fence + 'vcard'];
    lines.push(`url: ${meta.url}`);
    if (meta.title) lines.push(`title: ${meta.title}`);
    if (meta.cover) lines.push(`cover: ${meta.cover}`);
    if (meta.platform) lines.push(`platform: ${meta.platform}`);
    if (meta.duration) lines.push(`duration: ${meta.duration}`);
    if (meta.uploader) lines.push(`uploader: ${meta.uploader}`);
    lines.push(fence);
    return lines.join('\n');
  }

  async insertCardAt(editor, url) {
    const notice = new Notice('正在解析视频封面…', 0);
    let meta;
    try {
      meta = await this.resolveMeta(url);
    } catch (e) {
      meta = Object.assign({ url }, detectPlatform(url));
      console.warn('resolveMeta failed', e);
    }
    notice.hide();
    const text = this.buildCardMarkdown(meta);
    const cursor = editor.getCursor();
    editor.replaceRange(text + '\n', cursor);
    const pos = { line: cursor.line, ch: cursor.ch + text.length + 1 };
    editor.setCursor(pos);
    new Notice(meta.title ? `已插入卡片：${meta.title}` : '已插入卡片（封面可点右下角解析补全）');
  }

  async ensureFolder(folder) {
    const parts = folder.split('/').filter(Boolean);
    let cur = '';
    for (const part of parts) {
      cur = cur ? `${cur}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(cur)) {
        await this.app.vault.createFolder(cur).catch(() => {});
      }
    }
  }

  /* ---------- Canvas ---------- */

  getActiveCanvasView() {
    const obs = require('obsidian');
    try {
      if (obs.CanvasView) {
        const v = this.app.workspace.getActiveViewOfType(obs.CanvasView);
        if (v) return v;
      }
    } catch (e) { /* ignore */ }
    const leaves = this.app.workspace.getLeavesOfType('canvas');
    return leaves.length ? leaves[0].view : null;
  }

  async canvasInsert(canvasArg) {
    let canvas = canvasArg;
    if (!canvas) {
      const view = this.getActiveCanvasView();
      if (!view || !view.canvas) {
        new Notice('请先打开一个 Canvas 画布，再执行此命令');
        return;
      }
      canvas = view.canvas;
    }
    let url = '';
    try {
      const { clipboard } = require('electron');
      url = extractFirstUrl(clipboard.readText());
    } catch (e) { /* ignore */ }
    if (!url) url = await this.openInsertModal();
    if (!url) return;

    const notice = new Notice('正在解析封面并写入画布…', 0);
    let meta;
    try { meta = await this.resolveMeta(url); }
    catch (e) { meta = Object.assign({ url }, detectPlatform(url)); }
    notice.hide();

    await this.ensureFolder(CARD_FOLDER);
    const fname = `${safeFileName(meta.title || platformLabel(meta.platform))}-${(meta.id || meta.bvid || meta.ytId || '').slice(-6) || Date.now()}.md`;
    const path = `${CARD_FOLDER}/${fname}`;
    const md = this.buildCardMarkdown(meta);
    let tfile = this.app.vault.getAbstractFileByPath(path);
    if (!tfile) tfile = await this.app.vault.create(path, md);

    const n = (canvas.nodes || []).length;
    const x = 140 + n * 26;
    const y = 140 + n * 18;
    let node = null;
    try {
      node = canvas.createNode({ type: 'file', file: tfile, x, y, width: 420, height: 320 });
    } catch (e1) {
      try { node = canvas.createNode({ type: 'file', file: tfile.path, x, y, width: 420, height: 320 }); }
      catch (e2) { console.warn('canvas file node failed', e1, e2); }
    }
    if (!node) {
      try {
        node = canvas.createNode({ type: 'text', text: md, x, y, width: 420, height: 320 });
      } catch (e3) { console.warn('canvas text node failed', e3); }
    }
    if (node) {
      new Notice('已在画布插入视频卡片');
    } else {
      await this.app.workspace.getLeaf('tab').openFile(tfile);
      new Notice('当前 Obsidian 版本的画布节点接口受限，已打开卡片笔记，可手动拖入画布', 9000);
    }
  }
};

module.exports.detectPlatform = detectPlatform;
module.exports.parseVcardSource = parseVcardSource;
module.exports.formatDuration = formatDuration;
module.exports.buildEmbed = buildEmbed;
module.exports.guessCover = guessCover;
module.exports.extractFirstUrl = extractFirstUrl;
