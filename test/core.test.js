const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'obsidian') {
    return {
      Plugin: class {},
      PluginSettingTab: class {},
      Setting: class {},
      Notice: class {},
      Modal: class {},
      requestUrl: async () => ({}),
      MarkdownRenderer: {
        render: (app, text, el, sourcePath, component) => {
          el._rendered = text;
          el._sourcePath = sourcePath;
        }
      }
    };
  }
  return origLoad.apply(this, arguments);
};

const vc = require('../main.js');

test('平台识别：B站 / YouTube / 抖音', () => {
  assert.equal(vc.detectPlatform('https://www.bilibili.com/video/BV1xx411c7mD').platform, 'bilibili');
  assert.equal(vc.detectPlatform('https://www.youtube.com/watch?v=dQw4w9WgXcQ').platform, 'youtube');
  assert.equal(vc.detectPlatform('https://www.douyin.com/video/7123456789').platform, 'douyin');
});

test('parseVcardSource：兼容旧字段（仅 url/title/cover/duration/uploader）', () => {
  const m = vc.parseVcardSource('url: https://www.bilibili.com/video/BV1abc\ntitle: 旧卡片\ncover: https://img/c.jpg\nduration: 95\nuploader: 某UP');
  assert.equal(m.url, 'https://www.bilibili.com/video/BV1abc');
  assert.equal(m.title, '旧卡片');
  assert.equal(m.cover, 'https://img/c.jpg');
  assert.equal(m.duration, 95);
  assert.equal(m.uploader, '某UP');
  assert.equal(m.note, '');
  assert.equal(m.notes, '');
  assert.deepEqual(m.tags, []);
});

test('parseVcardSource：解析 VPS 导出的 note / notes 块标量 / tags / category / videoType / 收藏 / vpsId', () => {
  const src = [
    'url: https://www.bilibili.com/video/BV1abc',
    'title: 测试视频',
    'cover: https://img/cover.jpg',
    'platform: bilibili',
    'duration: 209',
    'uploader: UP主',
    'category: 学习',
    'videoType: 教育',
    'tags: 教程, Kotlin',
    'note: 单行备注',
    'notes: |',
    '  笔记第一行',
    '  第二行',
    '',
    '  第四行（中间空行保留）',
    'vpsId: l1',
    'vpsSource: link',
    'favorite: true',
    'archived: false',
    'updatedAt: 2026-01-02T00:00:00.000Z'
  ].join('\n');
  const m = vc.parseVcardSource(src);
  assert.equal(m.duration, 209);
  assert.equal(m.category, '学习');
  assert.equal(m.videoType, '教育');
  assert.deepEqual(m.tags, ['教程', 'Kotlin']);
  assert.equal(m.note, '单行备注');
  assert.equal(m.notes, '笔记第一行\n第二行\n\n第四行（中间空行保留）');
  assert.equal(m.vpsId, 'l1');
  assert.equal(m.vpsSource, 'link');
  assert.equal(m.favorite, true);
  assert.equal(m.archived, false);
  assert.equal(m.updatedAt, '2026-01-02T00:00:00.000Z');
});

test('parseVcardSource：多行 note 块标量与缩进续行', () => {
  const block = vc.parseVcardSource('url: https://a.com/v\nnote: |\n  第一行\n  第二行\ntitle: T');
  assert.equal(block.note, '第一行\n第二行');
  assert.equal(block.title, 'T');

  const cont = vc.parseVcardSource('url: https://a.com/v\nnote: 第一行\n  第二行\ntitle: T');
  assert.equal(cont.note, '第一行\n第二行');
  assert.equal(cont.title, 'T');
});

test('buildVcardBlock → parseVcardSource 往返保持一致', () => {
  const meta = {
    url: 'https://www.bilibili.com/video/BV1abc',
    title: '测试视频', cover: 'https://img/c.jpg', platform: 'bilibili',
    duration: 209, uploader: 'UP主', category: '学习', videoType: '教育',
    tags: ['教程', 'Kotlin'], note: '单行备注', notes: '第一行\n第二行\n```危险围栏```',
    favorite: true, vpsId: 'l1', vpsSource: 'link', updatedAt: '2026-01-02T00:00:00.000Z'
  };
  const block = vc.buildVcardBlock(meta);
  // 内容里有 ``` 时围栏自动加长为 4 个反引号，不插入零宽字符，原样保留笔记
  assert.ok(block.startsWith('````vcard\n'));
  assert.ok(block.endsWith('\n````'));
  const inner = block.split('\n').slice(1, -1).join('\n');
  assert.ok(inner.includes('```危险围栏```'));
  assert.equal(inner.includes('\u200B'), false);
  assert.equal(inner.split('\n').some((l) => l.trim() === '````'), false);

  const back = vc.parseVcardSource(inner);
  assert.equal(back.url, meta.url);
  assert.equal(back.title, meta.title);
  assert.equal(back.cover, meta.cover);
  assert.equal(back.duration, 209);
  assert.equal(back.uploader, 'UP主');
  assert.equal(back.category, '学习');
  assert.equal(back.videoType, '教育');
  assert.deepEqual(back.tags, ['教程', 'Kotlin']);
  assert.equal(back.note, '单行备注');
  assert.equal(back.notes, '第一行\n第二行\n```危险围栏```');
  assert.equal(back.favorite, true);
  assert.equal(back.vpsId, 'l1');
  assert.equal(back.vpsSource, 'link');
  assert.equal(back.updatedAt, meta.updatedAt);
});

test('normalizeVpsData：兼容 vps-obsidian-cards.json / links.json / crawl.json 并去重', () => {
  const doc = {
    schema: 'vps-obsidian-cards',
    items: [
      { id: 'l1', source: 'link', url: 'https://www.bilibili.com/video/BV1a', title: '链接A', note: '备注A', tags: ['x'], favorite: true, category: '学习' },
      { id: 'j2', source: 'crawl', url: 'https://www.bilibili.com/video/BV1b', title: '爬取B', note: '清单备注', notes: '主题：设计\n\n简介', duration: 12 }
    ]
  };
  const items = vc.normalizeVpsData(doc);
  assert.equal(items.length, 2);
  assert.equal(items[0].note, '备注A');
  assert.equal(items[0].favorite, true);
  assert.deepEqual(items[0].tags, ['x']);
  assert.equal(items[1].source, 'crawl');
  assert.equal(items[1].notes, '主题：设计\n\n简介');

  const linksOnly = vc.normalizeVpsData({ links: [
    { id: '1', url: 'https://a.com/1', title: 't', note: 'n', status: 'archived', thumbUrl: 'https://c/1.jpg' },
    { id: '2', url: 'https://a.com/1/', title: '重复', note: 'dup' },
    { id: '3', url: 'not-a-url' }
  ] });
  assert.equal(linksOnly.length, 1);
  assert.equal(linksOnly[0].archived, true);
  assert.equal(linksOnly[0].cover, 'https://c/1.jpg');

  const crawlOnly = vc.normalizeVpsData({ jobs: [
    { id: 'j', url: 'https://v.youku.com/v1', title: 'j', note: '任务备注', description: '视频简介', subject: '主题词', uploader: 'up', duration: 3 }
  ], watch: [
    { id: 'w', url: 'https://v.youku.com/v1', title: '重复' },
    { id: 'w2', url: 'https://v.qq.com/x', title: '清单', note: '清单备注' }
  ] });
  assert.equal(crawlOnly.length, 2);
  assert.equal(crawlOnly[0].notes, '视频简介');
  assert.equal(crawlOnly[1].note, '清单备注');
  assert.equal(crawlOnly[1].source, 'watch');

  assert.deepEqual(vc.normalizeVpsData(null), []);
});

test('buildVpsCardFile：frontmatter + vcard，note/notes 可被重新解析', () => {
  const item = vc.normalizeVpsData({ items: [{
    id: 'l1', source: 'link', url: 'https://www.bilibili.com/video/BV1abc',
    title: '测试 视频/标题:带*字符?', cover: 'https://img/c.jpg', platform: '',
    category: '学习', videoType: '教育', tags: ['教程', 'Kotlin'],
    note: '短备注', notes: '第一行\n第二行', favorite: true, archived: false,
    updatedAt: '2026-01-02T00:00:00.000Z'
  }] })[0];
  const file = vc.buildVpsCardFile(item);
  assert.ok(file.startsWith('---\n'));
  assert.ok(file.includes('vpsId: "l1"'));
  assert.ok(file.includes('tags: ["教程", "Kotlin"]'));
  assert.ok(file.includes('```vcard\n'));

  const m = file.match(/```vcard\n([\s\S]*?)\n```/);
  assert.ok(m, 'vcard block exists');
  const parsed = vc.parseVcardSource(m[1]);
  assert.equal(parsed.url, item.url);
  assert.equal(parsed.title, item.title);
  assert.equal(parsed.platform, 'bilibili'); // 空平台由 url 自动识别
  assert.equal(parsed.duration, 0);
  assert.equal(parsed.note, '短备注');
  assert.equal(parsed.notes, '第一行\n第二行');
  assert.deepEqual(parsed.tags, ['教程', 'Kotlin']);
  assert.equal(parsed.favorite, true);
  assert.equal(parsed.vpsId, 'l1');
  assert.equal(parsed.vpsSource, 'link');
});

test('vpsCardFileName：与 VPS 导出文件名规则一致（标题清洗 + URL 短哈希）', () => {
  const item = { title: '测试 视频/标题:带*字符?', url: 'https://www.bilibili.com/video/BV1abc' };
  const name = vc.vpsCardFileName(item);
  assert.match(name, /^测试 视频_标题_带_字符_-[0-9a-f]{6}\.md$/);
  assert.equal(name, vc.vpsCardFileName({ ...item, url: '  HTTPS://WWW.BILIBILI.COM/VIDEO/BV1ABC  ' }));
  assert.equal(vc.shortHash('https://www.bilibili.com/video/BV1abc').length, 6);
});

test('updateCardSource 所用正则：能匹配 vcard 代码块（含前后文本）', () => {
  const text = '# 我的笔记\n\n```vcard\nurl: https://a.com/v\nnote: 旧备注\n```\n\n后面还有其他内容\n';
  const lines = text.split('\n');
  let open = -1, close = -1;
  for (let i = 0; i < lines.length; i++) if (/^\s*```vcard\s*$/.test(lines[i])) { open = i; break; }
  for (let i = open + 1; i < lines.length; i++) if (/^\s*```\s*$/.test(lines[i])) { close = i; break; }
  assert.equal(open, 2);
  assert.equal(close, 5);
  const merged = Object.assign(
    {},
    vc.parseVcardSource(lines.slice(open + 1, close).join('\n')),
    { note: '新备注', notes: '新笔记' }
  );
  const block = vc.buildVcardBlock(merged).split('\n');
  const out = lines.slice(0, open + 1).concat(block.slice(1, -1), lines.slice(close));
  const updated = out.join('\n');
  assert.ok(updated.includes('note: 新备注'));
  assert.ok(updated.includes('notes: 新笔记'));
  assert.ok(updated.includes('后面还有其他内容'));
  assert.ok(updated.includes('# 我的笔记'));
});

test('importVpsData：批量生成卡片（含备注/笔记）、重复跳过、可覆盖、可仅导入带备注', async () => {
  const plugin = Object.create(vc.prototype);
  plugin.settings = { vpsImportFolder: '视频卡片/VPS', vpsOverwrite: false };
  const files = {};
  const folders = [];
  plugin.app = {
    vault: {
      getAbstractFileByPath: (p) => (files[p] !== undefined ? { path: p } : null),
      create: async (p, content) => { files[p] = content; return { path: p }; },
      modify: async (f, content) => { files[f.path] = content; },
      createFolder: async (p) => { folders.push(p); }
    }
  };
  const doc = {
    schema: 'vps-obsidian-cards', version: 1,
    items: [
      { id: 'l1', source: 'link', url: 'https://www.bilibili.com/video/BV1a', title: '带备注', note: '备注A', notes: '笔记A\n第二行', tags: ['教程'] },
      { id: 'l2', source: 'link', url: 'https://www.bilibili.com/video/BV1b', title: '无备注' },
      { id: 'j3', source: 'crawl', url: 'https://www.bilibili.com/video/BV1c', title: '爬取任务', note: '任务备注', notes: '视频简介', duration: 100 }
    ]
  };

  const r1 = await plugin.importVpsData({ data: doc, overwrite: false, onlyWithNote: false });
  assert.equal(r1.total, 3);
  assert.equal(r1.added, 3);
  assert.equal(r1.skipped, 0);
  assert.equal(r1.folder, '视频卡片/VPS');
  assert.ok(folders.includes('视频卡片') && folders.includes('视频卡片/VPS'));
  const paths = Object.keys(files);
  assert.equal(paths.length, 3);
  const noteFile = paths.find((p) => p.includes('带备注-'));
  assert.ok(noteFile, 'named by title + url short hash');
  const parsed = vc.parseVcardSource(files[noteFile].match(/```vcard\n([\s\S]*?)\n```/)[1]);
  assert.equal(parsed.note, '备注A');
  assert.equal(parsed.notes, '笔记A\n第二行');
  assert.deepEqual(parsed.tags, ['教程']);
  const crawlFile = paths.find((p) => p.includes('爬取任务-'));
  const crawlParsed = vc.parseVcardSource(files[crawlFile].match(/```vcard\n([\s\S]*?)\n```/)[1]);
  assert.equal(crawlParsed.platform, 'bilibili');
  assert.equal(crawlParsed.duration, 100);
  assert.equal(crawlParsed.vpsSource, 'crawl');

  // 再次导入：默认跳过
  const r2 = await plugin.importVpsData({ data: doc, overwrite: false });
  assert.equal(r2.added, 0);
  assert.equal(r2.skipped, 3);

  // 仅带备注 + 覆盖
  const doc2 = { items: [{ id: 'l1', source: 'link', url: 'https://www.bilibili.com/video/BV1a', title: '带备注', note: '新备注' }] };
  const r3 = await plugin.importVpsData({ data: doc2, overwrite: true, onlyWithNote: true });
  assert.equal(r3.added, 0);
  assert.equal(r3.updated, 1);
  const updated = vc.parseVcardSource(files[noteFile].match(/```vcard\n([\s\S]*?)\n```/)[1]);
  assert.equal(updated.note, '新备注');
  assert.equal(updated.notes, '');

  const r4 = await plugin.importVpsData({ data: doc2, overwrite: false, onlyWithNote: true });
  assert.equal(r4.added, 0);
  assert.equal(r4.skipped, 1);
});


test('parseVcardSource：支持 |-, |+, > 折叠块标量与任意键块标量', () => {
  const src = [
    'url: https://a.com/v',
    'note: |-',
    '  第一行',
    '    缩进保留',
    '',
    '  最后一行',
    'notes: >',
    '  折叠第一行',
    '  折叠第二行',
    '',
    '  新段落',
    'vpsId: |',
    '  block-id'
  ].join('\n');
  const m = vc.parseVcardSource(src);
  assert.equal(m.note, '第一行\n  缩进保留\n\n最后一行');
  assert.equal(m.notes, '折叠第一行 折叠第二行\n新段落');
  assert.equal(m.vpsId, 'block-id');
});

test('findVcardFence：支持 4+ 反引号与波浪线围栏', () => {
  const lines = [
    '# 标题',
    '````vcard',
    'url: https://a.com/v',
    'note: |',
    '  有 ``` 代码',
    '```',
    '````',
    '后面内容'
  ];
  const r = vc.findVcardFence(lines, 0, lines.length - 1);
  assert.deepEqual(r, { open: 1, close: 6 });
  const tilde = ['~~~vcard', 'url: https://a.com/v', '~~~'];
  assert.deepEqual(vc.findVcardFence(tilde, 0, tilde.length - 1), { open: 0, close: 2 });
  assert.equal(vc.findVcardFence(['```vcard', 'url: x'], 0, 1), null);
});

test('fenceForText / assetNamesIn / rewriteAssetUris', () => {
  assert.equal(vc.fenceForText('无围栏'), '```');
  assert.equal(vc.fenceForText('有 ``` 三个'), '````');
  assert.equal(vc.fenceForText('有 ```` 四个'), '`````');
  assert.deepEqual(vc.assetNamesIn('![a](vps-asset://a.png) ![b](vps-asset://b_1.jpg) ![a](vps-asset://a.png)'), ['a.png', 'b_1.jpg']);
  const out = vc.rewriteAssetUris('![a](vps-asset://a.png) ![b](vps-asset://b.png)', 'attachments', ['a.png']);
  assert.equal(out, '![a](attachments/a.png) ![b](vps-asset://b.png)');
  assert.equal(vc.rewriteAssetUris('x vps-asset://a.png', '视频卡片/VPS/attachments/'), 'x 视频卡片/VPS/attachments/a.png');
});

test('renderNoteMarkdown：优先 MarkdownRenderer 渲染，失败回退纯文本', () => {
  const classes = [];
  const el = { addClass: (c) => classes.push(c), createDiv: (o) => { el._fallback = o; }, empty: () => {} };
  const ok = vc.renderNoteMarkdown({}, {}, el, '**加粗** ![图](attachments/a.png)', '视频卡片/VPS/a.md', '**加粗**');
  assert.equal(ok, true);
  assert.ok(classes.includes('markdown-rendered'));
  assert.equal(el._rendered, '**加粗** ![图](attachments/a.png)');
  assert.equal(el._sourcePath, '视频卡片/VPS/a.md');
});

test('importVpsData：复制 assets 到 attachments 并改写 vps-asset:// 引用', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-assets-'));
  fs.mkdirSync(path.join(tmp, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'assets', 'pic_1.png'), Buffer.from([1, 2, 3, 4]));
  fs.writeFileSync(path.join(tmp, 'vps-obsidian-cards.json'), JSON.stringify({
    schema: 'vps-obsidian-cards',
    assets: [{ name: 'pic_1.png', path: 'assets/pic_1.png' }],
    items: [{
      id: 'l1', source: 'link', url: 'https://www.bilibili.com/video/BV1pic',
      title: '带图卡片', note: '看图 ![图](vps-asset://pic_1.png)', notes: '缺失 ![x](vps-asset://missing.png)'
    }]
  }));

  const plugin = Object.create(vc.prototype);
  plugin.settings = { vpsImportFolder: '视频卡片/VPS', vpsOverwrite: false, vpsImportPath: '' };
  const files = {};
  const binaries = {};
  const folders = [];
  plugin.app = {
    vault: {
      getAbstractFileByPath: (p) => (files[p] !== undefined || binaries[p] !== undefined ? { path: p } : null),
      create: async (p, content) => { files[p] = content; return { path: p }; },
      modify: async (f, content) => { files[f.path] = content; },
      createBinary: async (p, buf) => { binaries[p] = Buffer.from(buf); return { path: p }; },
      createFolder: async (p) => { folders.push(p); }
    }
  };
  const r = await plugin.importVpsData({ path: tmp });
  assert.equal(r.added, 1);
  assert.equal(r.assets, 1);
  const cardPath = Object.keys(files).find((p) => p.includes('带图卡片-'));
  assert.ok(cardPath);
  assert.ok(files[cardPath].includes('note: 看图 ![图](attachments/pic_1.png)'));
  assert.ok(files[cardPath].includes('notes: 缺失 ![x](vps-asset://missing.png)'));
  assert.ok(binaries['视频卡片/VPS/attachments/pic_1.png']);
  assert.deepEqual([...binaries['视频卡片/VPS/attachments/pic_1.png']], [1, 2, 3, 4]);
  assert.ok(folders.includes('视频卡片/VPS/attachments'));
  fs.rmSync(tmp, { recursive: true, force: true });
});
