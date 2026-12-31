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
  latest: '0.3.0',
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
  engineInfo: null,
  // VPS 联动：VPS 导出的 vps-obsidian-cards.json（或所在目录 / links.json / crawl.json）
  vpsImportPath: '',
  vpsImportFolder: '视频卡片/VPS',
  vpsOverwrite: false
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
  const meta = {
    url: '', title: '', cover: '', platform: '', duration: 0, uploader: '',
    note: '', notes: '', tags: [], category: '', videoType: '',
    favorite: false, archived: false, vpsId: '', vpsSource: '', updatedAt: ''
  };
  const lines = String(source || '').split(/\r?\n/);
  let bareUrl = '';
  let blockKey = '';
  let blockLines = [];
  let blockIndent = 2;
  let blockFolded = false;

  const assign = (k, v) => {
    if (k === 'url') meta.url = v;
    else if (k === 'title') meta.title = v;
    else if (k === 'cover' || k === 'thumb') meta.cover = v;
    else if (k === 'platform') meta.platform = v;
    else if (k === 'duration') meta.duration = Number(v) || 0;
    else if (k === 'uploader' || k === 'author') meta.uploader = v;
    else if (k === 'note') meta.note = v;
    else if (k === 'notes') meta.notes = v;
    else if (k === 'tags') meta.tags = String(v).split(/[,，]/).map((x) => x.trim()).filter(Boolean);
    else if (k === 'category') meta.category = v;
    else if (k === 'videotype' || k === 'type') meta.videoType = v;
    else if (k === 'favorite') meta.favorite = /^(true|1|yes|是)$/i.test(v);
    else if (k === 'archived') meta.archived = /^(true|1|yes|是)$/i.test(v);
    else if (k === 'vpsid') meta.vpsId = v;
    else if (k === 'vpssource') meta.vpsSource = v;
    else if (k === 'updatedat') meta.updatedAt = v;
  };
  const appendScalar = (k, extra) => {
    if (!extra) return;
    if (k === 'note') meta.note = [meta.note, extra].filter(Boolean).join('\n');
    else if (k === 'notes') meta.notes = [meta.notes, extra].filter(Boolean).join('\n');
    else if (k === 'title') meta.title = [meta.title, extra].filter(Boolean).join(' ');
  };
  const flushBlock = () => {
    if (!blockKey) return;
    let text;
    if (blockFolded) {
      // YAML 折叠块（>）：相邻非空行用空格连接，空行转为换行
      let out = '';
      let first = true;
      let blanks = 0;
      for (const ln of blockLines) {
        if (ln === '') { blanks++; continue; }
        if (!first) out += blanks > 0 ? '\n'.repeat(blanks) : ' ';
        out += ln;
        blanks = 0;
        first = false;
      }
      text = out;
    } else {
      text = blockLines.join('\n');
    }
    assign(blockKey, text.replace(/\s+$/, ''));
    blockKey = '';
    blockLines = [];
    blockFolded = false;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (blockKey) {
      if (line === '') { blockLines.push(''); continue; }
      const indent = raw.match(/^\s*/)[0].length;
      if (indent >= blockIndent) { blockLines.push(raw.slice(blockIndent)); continue; }
      flushBlock();
    }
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
      const bm = v.match(/^([|>])([+-]?)([1-9]?)$/);
      if (bm) {
        blockKey = k;
        blockFolded = bm[1] === '>';
        blockLines = [];
        let j = i + 1;
        while (j < lines.length && lines[j].trim() === '') j++;
        const ind = j < lines.length ? lines[j].match(/^\s*/)[0].length : 0;
        blockIndent = bm[3] ? Number(bm[3]) : (ind > 0 ? ind : 2);
        continue;
      }
      assign(k, v);
      // 未用「|」的缩进续行（note / notes / title）
      if (k === 'note' || k === 'notes' || k === 'title') {
        const cont = [];
        let j = i + 1;
        while (j < lines.length) {
          const r2 = lines[j];
          if (r2.trim() === '') break;
          const indent = r2.match(/^\s*/)[0].length;
          if (indent >= 2 && !/^\s*[a-zA-Z_]+\s*:/.test(r2)) { cont.push(r2.trim()); j++; } else break;
        }
        if (cont.length) {
          appendScalar(k, cont.join('\n'));
          i = j - 1;
        }
      }
      continue;
    }
    if (/^https?:\/\//i.test(line) && !bareUrl) bareUrl = line;
  }
  flushBlock();
  if (!meta.url && bareUrl) meta.url = bareUrl;
  return meta;
}

/* ---------------- vcard 生成（写回源文件 / 导入 VPS 卡片共用） ---------------- */

function yamlOneLine(v) {
  return String(v == null ? '' : v).replace(/\s*\r?\n\s*/g, ' ').trim();
}

// 根据内容动态计算反引号围栏长度：内容中最长连续反引号 + 1（最少 3 个），
// 这样笔记里出现 ``` 代码块时不会提前闭合 vcard 块，也不破坏原内容。
function fenceForText(v, min = 3) {
  const runs = String(v == null ? '' : v).match(/`+/g) || [];
  let longest = 0;
  for (const r of runs) longest = Math.max(longest, r.length);
  return '`'.repeat(Math.max(min || 3, longest + 1));
}

function vcardMetaFrom(item) {
  const it = item || {};
  const p = it.platform || detectPlatform(it.url || '').platform;
  return {
    url: String(it.url || '').trim(),
    title: it.title || '',
    cover: it.cover || '',
    platform: p || 'generic',
    duration: Number(it.duration) || 0,
    uploader: it.uploader || '',
    category: it.category || '',
    videoType: it.videoType || '',
    tags: Array.isArray(it.tags) ? it.tags : [],
    note: it.note || '',
    notes: it.notes || '',
    favorite: !!it.favorite,
    archived: !!it.archived,
    vpsId: it.vpsId || it.id || '',
    vpsSource: it.vpsSource || it.source || '',
    updatedAt: it.updatedAt || ''
  };
}

function buildVcardBlock(meta) {
  const m = vcardMetaFrom(meta);
  const lines = [];
  lines.push(`url: ${yamlOneLine(m.url)}`);
  const kv = (k, v) => {
    const s = yamlOneLine(v);
    if (s) lines.push(`${k}: ${s}`);
  };
  kv('title', m.title);
  kv('cover', m.cover);
  kv('platform', m.platform);
  if (m.duration) lines.push(`duration: ${m.duration}`);
  kv('uploader', m.uploader);
  kv('category', m.category);
  kv('videoType', m.videoType);
  if (m.tags.length) kv('tags', m.tags.join(', '));
  const block = (k, v) => {
    const text = String(v == null ? '' : v).trim();
    if (!text) return;
    if (!text.includes('\n')) { lines.push(`${k}: ${yamlOneLine(text)}`); return; }
    lines.push(`${k}: |`);
    for (const ln of text.split('\n')) {
      lines.push(ln.trimEnd() === '' ? '' : `  ${ln.trimEnd()}`);
    }
  };
  block('note', m.note);
  block('notes', m.notes);
  kv('vpsId', m.vpsId);
  kv('vpsSource', m.vpsSource);
  if (m.favorite) lines.push('favorite: true');
  if (m.archived) lines.push('archived: true');
  kv('updatedAt', m.updatedAt);
  const body = lines.join('\n');
  const fence = fenceForText(body);
  return `${fence}vcard\n${body}\n${fence}`;
}

/* ---------------- VPS 导出数据归一化（vps-obsidian-cards.json / links.json / crawl.json） ---------------- */

function shortHash(str) {
  const s = String(str || '').trim().toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0').slice(0, 6);
}

function parseTags(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
  return [];
}

function normalizeVpsItem(raw, source) {
  const r = raw || {};
  const url = String(r.url || r.webpageUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) return null;
  const note = String(r.note || '').trim();
  let notes = String(r.notes || '').trim();
  if (!notes && r.description) notes = String(r.description).trim();
  if (!notes && r.subject) notes = `主题：${String(r.subject).trim()}`;
  if (!notes && r.summary) notes = String(r.summary).trim();
  return {
    id: String(r.id || ''),
    source: String(r.source || source || 'link'),
    url,
    title: String(r.title || '').trim(),
    cover: String(r.cover || r.thumbUrl || r.thumbnail || '').trim(),
    platform: String(r.platform || '').trim(),
    duration: Number(r.duration) || 0,
    uploader: String(r.uploader || '').trim(),
    category: String(r.category || '').trim(),
    videoType: String(r.videoType || '').trim(),
    tags: parseTags(r.tags),
    note,
    notes,
    favorite: !!r.favorite,
    archived: !!r.archived || r.status === 'archived',
    createdAt: String(r.createdAt || r.addedAt || r.at || ''),
    updatedAt: String(r.updatedAt || r.createdAt || r.addedAt || r.at || ''),
    file: String(r.file || r.archivedPath || '')
  };
}

function normalizeVpsData(data) {
  const out = [];
  const seen = new Set();
  const push = (raw, source) => {
    const it = normalizeVpsItem(raw, source);
    if (!it) return;
    const key = it.url.toLowerCase().replace(/\/+$/, '');
    if (seen.has(key)) return;
    seen.add(key);
    out.push(it);
  };
  if (!data) return out;
  if (Array.isArray(data.items)) for (const it of data.items) push(it, 'link');
  if (Array.isArray(data.links)) for (const it of data.links) push(it, 'link');
  if (Array.isArray(data.jobs)) for (const it of data.jobs) push(it, 'crawl');
  if (Array.isArray(data.watch)) for (const it of data.watch) push(it, 'watch');
  if (Array.isArray(data.library)) for (const it of data.library) push(it, 'library');
  return out;
}

/* ---------------- 笔记资源（vps-asset://）导入改写 ---------------- */

function assetNamesIn(text) {
  const out = [];
  const seen = new Set();
  const re = /vps-asset:\/\/([A-Za-z0-9][A-Za-z0-9._-]{0,80})/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    if (!seen.has(m[1])) { seen.add(m[1]); out.push(m[1]); }
  }
  return out;
}

function rewriteAssetUris(text, targetDir, onlyNames) {
  const prefix = String(targetDir || 'attachments').replace(/\/+$/, '');
  const allowed = onlyNames ? new Set(onlyNames) : null;
  return String(text || '').replace(/vps-asset:\/\/([A-Za-z0-9][A-Za-z0-9._-]{0,80})/g, (m0, n) => {
    if (allowed && !allowed.has(n)) return m0;
    return `${prefix}/${n}`;
  });
}

function vpsCardFileName(item) {
  const it = item || {};
  const base = String(it.title || it.url || 'video')
    .replace(/[\\/:*?"<>|#^\[\]\r\n\t]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim() || 'video';
  return `${base}-${shortHash(it.url)}.md`;
}

function buildVpsCardFile(item) {
  const it = item || {};
  const front = ['---'];
  if (it.id) front.push(`vpsId: ${JSON.stringify(it.id)}`);
  front.push(`vpsSource: ${it.source || 'link'}`);
  if (it.tags && it.tags.length) front.push(`tags: [${it.tags.map((t) => JSON.stringify(t)).join(', ')}]`);
  if (it.category) front.push(`category: ${JSON.stringify(it.category)}`);
  if (it.videoType) front.push(`videoType: ${JSON.stringify(it.videoType)}`);
  front.push(`favorite: ${!!it.favorite}`);
  front.push(`archived: ${!!it.archived}`);
  if (it.updatedAt) front.push(`updatedAt: ${JSON.stringify(it.updatedAt)}`);
  front.push('---');
  return `${front.join('\n')}\n\n${buildVcardBlock(vcardMetaFrom(item))}\n`;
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

/* ---------------- vcard 代码块定位（支持动态长度围栏） ---------------- */

function findVcardFence(lines, from, to) {
  const lo = Math.max(0, from || 0);
  const hi = Math.min(lines.length - 1, to == null ? lines.length - 1 : to);
  let open = -1;
  let fenceChar = '`';
  let fenceLen = 3;
  for (let i = lo; i <= hi; i++) {
    const m = String(lines[i]).match(/^\s*(`{3,}|~{3,})\s*vcard\s*$/);
    if (m) { open = i; fenceChar = m[1][0]; fenceLen = m[1].length; break; }
  }
  if (open < 0) return null;
  const closeRe = new RegExp('^\\s*' + (fenceChar === '`' ? '`' : '~') + '{' + fenceLen + ',}\\s*$');
  for (let i = open + 1; i <= hi; i++) {
    if (closeRe.test(String(lines[i]))) return { open, close: i };
  }
  return null;
}

/* ---------------- 卡片备注 Markdown 渲染 ---------------- */

function renderNoteMarkdown(app, component, container, text, sourcePath, fallbackText) {
  container.addClass('markdown-rendered');
  let rendered = false;
  try {
    const obs = require('obsidian');
    const MarkdownRenderer = obs && obs.MarkdownRenderer;
    if (MarkdownRenderer && typeof MarkdownRenderer.render === 'function') {
      MarkdownRenderer.render(app, text, container, sourcePath || '', component);
      rendered = true;
    } else if (MarkdownRenderer && typeof MarkdownRenderer.renderMarkdown === 'function') {
      MarkdownRenderer.renderMarkdown(text, container, sourcePath || '', component);
      rendered = true;
    }
  } catch (e) {
    console.warn('video-cards: render markdown note failed', e);
  }
  if (!rendered) {
    try { container.empty(); } catch (e) { container.textContent = ''; }
    if (typeof container.createDiv === 'function') {
      container.createDiv({ cls: 'vc-note-plain', text: fallbackText == null ? text : fallbackText });
    } else {
      container.textContent = text;
    }
  }
  return rendered;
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

/* ---------------- 编辑备注 / 笔记 Modal ---------------- */

class NoteEditModal extends Modal {
  constructor(app, opts) {
    super(app);
    this.opts = opts || {};
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.addClass('vc-note-modal');
    contentEl.createEl('h2', { text: '编辑卡片备注与笔记' });
    if (this.opts.title) contentEl.createEl('p', { cls: 'vc-modal-hint', text: this.opts.title });
    contentEl.createEl('label', { cls: 'vc-field-label', text: '备注（支持 Markdown / 图片 / Mermaid / 公式，显示在卡片上）' });
    this.noteInput = contentEl.createEl('textarea', {
      cls: 'vc-note-input vc-notes-input',
      attr: { rows: '4', placeholder: '可写多行备注，支持 Markdown、图片、思维导图、Mermaid、公式…' }
    });
    this.noteInput.value = this.opts.note || '';
    contentEl.createEl('label', { cls: 'vc-field-label', text: '补充笔记（多行，显示在备注下方）' });
    this.notesInput = contentEl.createEl('textarea', {
      cls: 'vc-notes-input',
      attr: { rows: '5', placeholder: '可写多行笔记…' }
    });
    this.notesInput.value = this.opts.notes || '';
    const row = contentEl.createDiv({ cls: 'vc-modal-row' });
    const cancel = row.createEl('button', { text: '取消' });
    cancel.addEventListener('click', () => this.close());
    const save = row.createEl('button', { text: '保存到卡片', cls: 'mod-cta' });
    save.addEventListener('click', () => {
      const note = this.noteInput.value.trim();
      const notes = this.notesInput.value.replace(/\r\n/g, '\n').trim();
      this.close();
      if (typeof this.opts.onSave === 'function') this.opts.onSave(note, notes);
    });
    setTimeout(() => this.noteInput.focus(), 30);
  }

  onClose() {
    this.contentEl.empty();
  }
}

/* ---------------- 导入 VPS 链接与笔记 Modal ---------------- */

class VpsImportModal extends Modal {
  constructor(app, plugin, onDone) {
    super(app);
    this.plugin = plugin;
    this.onDone = onDone;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.addClass('vc-import-modal');
    contentEl.createEl('h2', { text: '导入 VPS 链接与笔记' });
    contentEl.createEl('p', {
      cls: 'vc-modal-hint',
      text: '读取 VPS 导出的 vps-obsidian-cards.json（或 links.json / 视频抓取的 crawl.json，或这些文件所在目录），批量生成视频卡片，备注与笔记会一起写进卡片。'
    });

    contentEl.createEl('label', { cls: 'vc-field-label', text: 'VPS 导出文件或目录路径' });
    this.pathInput = contentEl.createEl('input', {
      cls: 'vc-note-input vc-import-path',
      attr: {
        type: 'text',
        placeholder: '例如 /Users/你/Documents/VPS导出 或 …/vps-obsidian-cards.json',
        value: this.plugin.settings.vpsImportPath || ''
      }
    });
    contentEl.createEl('p', {
      cls: 'vc-modal-hint vc-import-tip',
      text: '留空则自动查找：<仓库>/VPS导出/vps-obsidian-cards.json。也可以在插件设置里固定填写。'
    });

    const row = contentEl.createDiv({ cls: 'vc-modal-row vc-import-btns' });
    const readBtn = row.createEl('button', { text: '读取预览' });
    this.previewEl = contentEl.createDiv({ cls: 'vc-import-preview' });

    contentEl.createDiv({ cls: 'vc-import-options' });
    const optRow = contentEl.createDiv({ cls: 'vc-import-options' });
    this.onlyNoted = this.wrapCheck(optRow, '仅导入带备注 / 笔记的条目', false);
    this.overwrite = this.wrapCheck(optRow, '覆盖已存在的同名卡片', !!this.plugin.settings.vpsOverwrite);

    const row2 = contentEl.createDiv({ cls: 'vc-modal-row' });
    const cancel = row2.createEl('button', { text: '取消' });
    cancel.addEventListener('click', () => this.close());
    this.importBtn = row2.createEl('button', { text: '开始导入', cls: 'mod-cta' });
    this.importBtn.disabled = true;

    let previewData = null;
    readBtn.addEventListener('click', async () => {
      readBtn.disabled = true;
      readBtn.setText('读取中…');
      try {
        previewData = await this.plugin.readVpsSource(this.pathInput.value);
        const items = normalizeVpsData(previewData);
        const noted = items.filter((it) => it.note || it.notes).length;
        this.previewEl.empty();
        this.previewEl.createSpan({ cls: 'vc-import-ok', text: `读取成功：共 ${items.length} 条，其中 ${noted} 条带备注 / 笔记` });
        const list = this.previewEl.createDiv({ cls: 'vc-import-list' });
        for (const it of items.slice(0, 8)) {
          const line = list.createDiv({ cls: 'vc-import-item' });
          line.createSpan({ cls: 'vc-import-badge', text: it.source === 'link' ? '链接' : '爬取' });
          line.createSpan({ cls: 'vc-import-name', text: it.title || it.url });
          if (it.note || it.notes) line.createSpan({ cls: 'vc-import-note', text: '· ' + String(it.note || it.notes).replace(/\n/g, ' ').slice(0, 28) });
        }
        if (items.length > 8) this.previewEl.createDiv({ cls: 'vc-import-more', text: `… 还有 ${items.length - 8} 条` });
        this.importBtn.disabled = items.length === 0;
        this.importBtn.setText(items.length ? `开始导入（${items.length} 条）` : '开始导入');
      } catch (e) {
        this.previewEl.empty();
        this.previewEl.createSpan({ cls: 'vc-import-err', text: String(e.message || e) });
        this.importBtn.disabled = true;
      } finally {
        readBtn.disabled = false;
        readBtn.setText('读取预览');
      }
    });

    this.importBtn.addEventListener('click', async () => {
      if (!previewData) return;
      this.importBtn.disabled = true;
      this.importBtn.setText('导入中…');
      try {
        const p = this.pathInput.value.trim();
        this.plugin.settings.vpsImportPath = p;
        this.plugin.settings.vpsOverwrite = !!this.overwrite.checked;
        await this.plugin.saveSettings();
        const r = await this.plugin.importVpsData({
          path: p,
          data: previewData,
          onlyWithNote: !!this.onlyNoted.checked,
          overwrite: !!this.overwrite.checked
        });
        new Notice(
          `VPS 导入完成：新增 ${r.added} · 更新 ${r.updated} · 跳过 ${r.skipped}` +
            (r.assets ? ` · 附件 ${r.assets}` : '') +
            `（共 ${r.total} 条，目录 ${r.folder}）`,
          9000
        );
        this.close();
        if (typeof this.onDone === 'function') this.onDone(r);
      } catch (e) {
        new Notice('导入失败：' + (e.message || e), 9000);
        this.importBtn.disabled = false;
        this.importBtn.setText('开始导入');
      }
    });
  }

  wrapCheck(parent, text, checked) {
    const label = parent.createEl('label', { cls: 'vc-import-check' });
    const cb = label.createEl('input', { attr: { type: 'checkbox' } });
    cb.checked = !!checked;
    label.createSpan({ text });
    return cb;
  }

  onClose() {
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

    containerEl.createEl('h3', { text: 'VPS 联动（链接 + 备注 / 笔记）' });
    containerEl.createEl('p', {
      cls: 'vc-setting-note',
      text: '读取 VPS 导出目录里的 vps-obsidian-cards.json（或 links.json、视频抓取 crawl.json），批量生成视频卡片，VPS 里的备注与笔记会一起写进卡片。'
    });
    new Setting(containerEl)
      .setName('VPS 导出路径')
      .setDesc('填 vps-obsidian-cards.json 文件，或它所在的目录；留空自动查找 <仓库>/VPS导出/vps-obsidian-cards.json。')
      .addText((t) => t
        .setPlaceholder('例如 /Users/你/Documents/VPS导出')
        .setValue(this.plugin.settings.vpsImportPath || '')
        .onChange(async (v) => {
          this.plugin.settings.vpsImportPath = v.trim();
          await this.plugin.saveSettings();
        }));
    new Setting(containerEl)
      .setName('导入目标文件夹')
      .setDesc('导入时卡片笔记的生成位置（不存在会自动创建）。')
      .addText((t) => t
        .setValue(this.plugin.settings.vpsImportFolder || '视频卡片/VPS')
        .onChange(async (v) => {
          this.plugin.settings.vpsImportFolder = v.trim() || '视频卡片/VPS';
          await this.plugin.saveSettings();
        }));
    new Setting(containerEl)
      .setName('覆盖已存在的卡片')
      .setDesc('关闭时，已存在同名卡片会跳过（保留你在 Obsidian 里改过的备注 / 笔记）。')
      .addToggle((t) => t
        .setValue(!!this.plugin.settings.vpsOverwrite)
        .onChange(async (v) => {
          this.plugin.settings.vpsOverwrite = v;
          await this.plugin.saveSettings();
        }));
    new Setting(containerEl)
      .setName('导入 VPS 链接与笔记')
      .setDesc('打开导入窗口：可选路径、预览条数、按需覆盖，导入后卡片显示备注与笔记。')
      .addButton((b) => b.setButtonText('打开导入窗口').setCta().onClick(() => this.plugin.openVpsImport()));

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
      '6. 支持 B站、YouTube、AcFun、抖音、X、小红书等；部分平台（如 YouTube 高清、X）需要在上方配置 cookies / 代理。',
      '7. 卡片支持 <code>note</code>（备注）与 <code>notes</code>（多行笔记）字段；卡片底部点「✎ 备注」可编辑并写回当前笔记的 vcard 代码块。',
      '8. 在 VPS 里点「导出到 Obsidian 视频卡片」，再执行命令「导入 VPS 链接与笔记」，即可把 VPS 的链接、备注与笔记批量变成卡片。'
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

    this.registerMarkdownCodeBlockProcessor('vcard', (source, el, ctx) => {
      this.renderCard(source, el, ctx);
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
      id: 'vc-import-vps',
      name: '导入 VPS 链接与笔记（视频卡片）',
      callback: () => this.openVpsImport()
    });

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

  renderCard(source, el, ctx) {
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

    // 分类 / 类型 / 标签 chips（来自 vcard 字段或 VPS 导入）
    const chipTexts = [];
    if (parsed.category) chipTexts.push(parsed.category);
    if (parsed.videoType) chipTexts.push(parsed.videoType);
    if (Array.isArray(parsed.tags)) for (const t of parsed.tags) chipTexts.push('#' + t);
    if (chipTexts.length) {
      const chipRow = body.createDiv({ cls: 'vc-chips' });
      for (const c of chipTexts) chipRow.createSpan({ cls: 'vc-chip', text: c });
    }

    // 备注 / 笔记（来自 VPS 或卡片 note / notes 字段）
    // 用 Obsidian 自带 MarkdownRenderer 渲染：支持 Markdown、图片、Mermaid、MathJax、代码块
    const noteText = String(parsed.note || '').trim();
    const notesText = String(parsed.notes || '').trim();
    if (noteText || notesText) {
      const noteBox = body.createDiv({ cls: 'vc-notes' });
      if (noteText) {
        const b = noteBox.createDiv({ cls: 'vc-note-block' });
        b.createSpan({ cls: 'vc-note-label', text: '备注' });
        const el = b.createDiv({ cls: 'vc-note-text vc-note-md' });
        renderNoteMarkdown(this.app, this, el, noteText, ctx && ctx.sourcePath, noteText);
      }
      if (notesText) {
        const b = noteBox.createDiv({ cls: 'vc-note-block' });
        b.createSpan({ cls: 'vc-note-label', text: '笔记' });
        const el = b.createDiv({ cls: 'vc-note-text vc-note-md' });
        renderNoteMarkdown(this.app, this, el, notesText, ctx && ctx.sourcePath, notesText);
      }
    }

    // 卡片操作行：✎ 备注（写回当前 vcard 代码块）
    const actions = body.createDiv({ cls: 'vc-card-actions' });
    const editNoteBtn = actions.createEl('button', { cls: 'vc-note-edit-btn', text: '✎ 备注' });
    editNoteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      this.editCardNote(parsed, { el, ctx });
    });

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
    return buildVcardBlock(meta);
  }

  /* ---------- VPS 联动：导入链接 + 备注 / 笔记 ---------- */

  openVpsImport() {
    new VpsImportModal(this.app, this).open();
  }

  async readVpsSourceWithDir(pathStr) {
    const os = require('os');
    let p = String(pathStr || '').trim();
    if (!p) p = path.join(this.vaultBase(), 'VPS导出', 'vps-obsidian-cards.json');
    if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) {
      p = path.join(os.homedir(), p.slice(1));
    }
    if (!path.isAbsolute(p)) p = path.join(this.vaultBase(), p);
    let stat = null;
    try { stat = fs.statSync(p); } catch (e) { stat = null; }
    const candidates = [];
    if (stat && stat.isDirectory()) {
      candidates.push(
        path.join(p, 'vps-obsidian-cards.json'),
        path.join(p, 'links.json'),
        path.join(p, 'crawl.json')
      );
    } else if (stat && stat.isFile()) {
      candidates.push(p);
    } else {
      candidates.push(p, `${p}.json`, path.join(p, 'vps-obsidian-cards.json'));
    }
    for (const c of candidates) {
      try {
        if (fs.existsSync(c) && fs.statSync(c).isFile()) {
          return { data: JSON.parse(fs.readFileSync(c, 'utf8')), file: c, dir: path.dirname(c) };
        }
      } catch (e) { /* 尝试下一个 */ }
    }
    throw new Error(`无法读取 VPS 导出文件：${p}（请确认是 vps-obsidian-cards.json / links.json / crawl.json 或其所在目录）`);
  }

  async readVpsSource(pathStr) {
    return (await this.readVpsSourceWithDir(pathStr)).data;
  }

  async importVpsData(opts) {
    const o = opts || {};
    let data = o.data;
    let sourceDir = o.sourceDir || '';
    const pathArg = o.path || this.settings.vpsImportPath || '';
    if (!data) {
      const res = await this.readVpsSourceWithDir(pathArg);
      data = res.data;
      sourceDir = res.dir;
    } else if (!sourceDir && pathArg) {
      try {
        const res = await this.readVpsSourceWithDir(pathArg);
        sourceDir = res.dir;
      } catch (e) { /* 仅传 data 时允许没有源目录 */ }
    }
    let items = normalizeVpsData(data);
    if (o.onlyWithNote) items = items.filter((it) => it.note || it.notes);
    const folder = String(this.settings.vpsImportFolder || '视频卡片/VPS').replace(/^\/+|\/+$/g, '') || '视频卡片/VPS';
    await this.ensureFolder(folder);
    let added = 0, updated = 0, skipped = 0;
    const attFolder = `${folder}/attachments`;
    const copiedAssets = new Set();
    const copyAsset = async (name) => {
      if (!sourceDir || copiedAssets.has(name)) return copiedAssets.has(name);
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(name) || name.includes('..')) return false;
      const src = path.join(sourceDir, 'assets', name);
      let ok = false;
      try { ok = fs.existsSync(src) && fs.statSync(src).isFile(); } catch (e) { ok = false; }
      if (!ok) return false;
      const destPath = `${attFolder}/${name}`;
      if (this.app.vault.getAbstractFileByPath(destPath)) { copiedAssets.add(name); return true; }
      try {
        await this.ensureFolder(attFolder);
        const buf = fs.readFileSync(src);
        if (typeof this.app.vault.createBinary === 'function') {
          await this.app.vault.createBinary(destPath, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
        } else {
          await this.app.vault.create(destPath, buf.toString('base64'));
        }
        copiedAssets.add(name);
        return true;
      } catch (e) {
        console.warn('video-cards: copy asset failed', name, e);
        return false;
      }
    };
    for (const original of items) {
      let item = original;
      const names = assetNamesIn(`${item.note || ''}\n${item.notes || ''}`);
      if (names.length) {
        const okNames = [];
        for (const n of names) { if (await copyAsset(n)) okNames.push(n); }
        if (okNames.length) {
          item = Object.assign({}, item, {
            note: rewriteAssetUris(item.note, 'attachments', okNames),
            notes: rewriteAssetUris(item.notes, 'attachments', okNames)
          });
        }
      }
      const fname = vpsCardFileName(item);
      const p = `${folder}/${fname}`;
      const content = buildVpsCardFile(item);
      const existing = this.app.vault.getAbstractFileByPath(p);
      if (existing) {
        if (o.overwrite) { await this.app.vault.modify(existing, content); updated++; }
        else skipped++;
      } else {
        await this.app.vault.create(p, content);
        added++;
      }
    }
    return { added, updated, skipped, total: items.length, folder, assets: copiedAssets.size };
  }

  /* ---------- 卡片备注 / 笔记编辑（写回 vcard 代码块） ---------- */

  editCardNote(parsed, refs) {
    const meta = vcardMetaFrom(parsed);
    new NoteEditModal(this.app, {
      title: meta.title || meta.url,
      note: meta.note,
      notes: meta.notes,
      onSave: async (note, notes) => {
        meta.note = note;
        meta.notes = notes;
        let saved = false;
        try {
          saved = await this.updateCardSource(meta, refs, note, notes);
        } catch (e) {
          console.warn('save card note failed', e);
        }
        if (!saved) {
          new Notice('未能写回源文件（卡片需位于 Markdown 笔记的 vcard 代码块中）', 6000);
          return;
        }
        new Notice('备注已保存到卡片');
        try {
          const inner = buildVcardBlock(meta).split('\n').slice(1, -1).join('\n');
          if (refs && refs.el) {
            refs.el.empty();
            this.renderCard(inner, refs.el, refs.ctx);
          }
        } catch (e) { /* 文件变更会触发 Obsidian 重新渲染 */ }
      }
    }).open();
  }

  async updateCardSource(meta, refs, note, notes) {
    const ctx = refs && refs.ctx;
    const el = refs && refs.el;
    if (!ctx || !ctx.sourcePath || typeof ctx.getSectionInfo !== 'function') return false;
    const file = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
    if (!file) return false;
    let info = null;
    try { info = ctx.getSectionInfo(el); } catch (e) { info = null; }
    if (!info) return false;
    let changed = false;
    await this.app.vault.process(file, (data) => {
      const lines = data.split('\n');
      const start = Number.isFinite(info.lineStart) ? info.lineStart : 0;
      const end = Number.isFinite(info.lineEnd) ? info.lineEnd : lines.length - 1;
      const from = Math.max(0, start - 2);
      const to = Math.min(lines.length - 1, end + 2);
      const range = findVcardFence(lines, from, to);
      if (!range) return data;
      const { open, close } = range;
      const innerRaw = lines.slice(open + 1, close).join('\n');
      const merged = Object.assign(
        {},
        vcardMetaFrom(parseVcardSource(innerRaw)),
        vcardMetaFrom(meta),
        { note: note || '', notes: notes || '' }
      );
      const block = buildVcardBlock(merged).split('\n');
      const out = lines.slice(0, open).concat(block, lines.slice(close + 1));
      changed = true;
      return out.join('\n');
    });
    return changed;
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
module.exports.buildVcardBlock = buildVcardBlock;
module.exports.normalizeVpsData = normalizeVpsData;
module.exports.normalizeVpsItem = normalizeVpsItem;
module.exports.buildVpsCardFile = buildVpsCardFile;
module.exports.vpsCardFileName = vpsCardFileName;
module.exports.shortHash = shortHash;
module.exports.fenceForText = fenceForText;
module.exports.assetNamesIn = assetNamesIn;
module.exports.rewriteAssetUris = rewriteAssetUris;
module.exports.findVcardFence = findVcardFence;
module.exports.renderNoteMarkdown = renderNoteMarkdown;
