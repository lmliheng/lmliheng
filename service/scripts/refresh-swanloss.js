#!/usr/bin/env node
/**
 * 取 SwanLab 用户主页上的全部公开项目：
 *   1) 每个项目的 loss 曲线预渲染成 SVG（auto/light/dark），写进 service/data/swanloss.js；
 *   2) 用项目名（实验名）、项目简介和曲线卡片自动重写 readme.md 里 swanlab:auto 标记之间的内容。
 *
 * 为什么要预生成：GitHub 的 Camo 图片代理只等几秒，在线实时拉 SwanLab（国内接口
 * 偶尔 5–8 秒）会让 README 的图变成破图；预生成后 /api/swanloss 只是读字符串，请求毫秒级返回。
 * 由 .github/workflows/refresh-swanloss.yml 每 30 分钟跑一次，有变化时删新部署并提交 readme。
 */
const fs = require('fs');
const path = require('path');
const { curves, listProjects, projectInfo } = require('../lib/swanlab');
const { lossSvg } = require('../lib/swanloss');

const USER = process.env.SWANLAB_USER || 'lmliheng';
const METRIC = process.env.SWANLAB_METRIC || 'loss';
const OUT = path.join(__dirname, '..', 'data', 'swanloss.js');
const README = path.join(__dirname, '..', '..', 'readme.md');
const BASE_URL = process.env.BASE_URL || 'https://profile-cards-hazel-gamma.vercel.app';
const THEMES = ['auto', 'light', 'dark'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function mdEsc(s) {
  return String(s || '').replace(/[\\`*_[\]<>]/g, '\\$&').replace(/\r?\n+/g, ' ');
}

/* 解析 README 里上一次生成的区块：项目名 → 原始条目文本（网络抖动时原样保留） */
function previousSections(md) {
  const map = new Map();
  const m = md.match(/<!-- swanlab:auto:start -->([\s\S]*?)<!-- swanlab:auto:end -->/);
  if (!m) return map;
  const inner = m[1];
  const heads = [...inner.matchAll(/^\*\*([^\n*]+?)\*\*(?:：[^\n]*)?$/gm)];
  for (let i = 0; i < heads.length; i++) {
    const start = heads[i].index;
    const end = i + 1 < heads.length ? heads[i + 1].index : inner.length;
    const key = heads[i][1].replace(/\\([\\`*_[\]<>])/g, '$1').trim().toLowerCase();
    map.set(key, inner.slice(start, end).trim());
  }
  return map;
}

function buildReadmeBlock(list) {
  const lines = ['<!-- swanlab:auto:start -->'];
  for (const data of list) {
    if (data.raw) { lines.push(data.raw); lines.push(''); continue; }
    const name = mdEsc(data.projectName || data.project);
    if (data.description) lines.push(`**${name}**：${mdEsc(data.description)}`);
    else lines.push(`**${name}**`);
    lines.push('');
    // 新项目还没有 loss 数据：先只放名称和简介，等第一条数据上来后再补曲线卡片
    if (data.noCurve) continue;
    const link = `https://swanlab.cn/@${encodeURIComponent(data.user)}/${encodeURIComponent(data.project)}`;
    const img =
      `${BASE_URL}/api/swanloss?user=${encodeURIComponent(data.user)}` +
      `&project=${encodeURIComponent(data.project)}&metric=${encodeURIComponent(METRIC)}`;
    lines.push('<details>');
    lines.push(`<summary>${name} ${METRIC} 曲线（点击展开）</summary>`);
    lines.push('');
    lines.push(`[![${name} ${METRIC} 曲线](${img})](${link})`);
    lines.push('');
    lines.push('</details>');
    lines.push('');
  }
  lines.push('<!-- swanlab:auto:end -->');
  return lines.join('\n');
}

(async () => {
  const slugs = await listProjects(USER);
  console.log(`SwanLab 主页发现项目：${slugs.join(', ')}`);

  let prevProjects = {};
  let prevSectionMap = new Map();
  if (fs.existsSync(OUT)) {
    try {
      const src = fs.readFileSync(OUT, 'utf8');
      const mm = src.match(/module\.exports\s*=\s*(\{[\s\S]*\});?\s*$/);
      if (mm) prevProjects = JSON.parse(mm[1]).projects || {};
    } catch { /* 旧快照读不出来就当没有 */ }
  }
  if (fs.existsSync(README)) prevSectionMap = previousSections(fs.readFileSync(README, 'utf8'));

  const projects = {};
  const readmeData = [];
  const failures = [];
  for (const slug of slugs) {
    let data = null;
    let lastErr = null;
    for (let i = 0; i < 3 && !data; i++) {
      try {
        data = await curves(USER, slug, METRIC);
      } catch (e) {
        lastErr = e;
        console.error(`${slug} 第 ${i + 1} 次取数据失败：${e && e.message}`);
        if (i < 2) await sleep(2000);
      }
    }
    if (!data && lastErr && lastErr.noData) {
      // 项目公开但还没有实验 / 还没有 loss 数据：先用名称和简介占位，不生成曲线快照
      try {
        const info = await projectInfo(USER, slug);
        readmeData.push({ ...info, noCurve: true });
        console.log(`已记录 ${slug}：暂无 ${METRIC} 数据，只写名称与简介`);
        continue;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!data) {
      // 网络抖动/超时不要把 README 已同步的条目删掉：沿用上次内容，快照也保留旧图
      const raw = prevSectionMap.get(mdEsc(slug).toLowerCase()) || prevSectionMap.get(slug.toLowerCase());
      if (raw) {
        readmeData.push({ raw });
        console.log(`${slug} 暂时取不到（${lastErr && lastErr.message}），沿用 README 里上次的内容`);
      }
      const prevKey = `${USER}/${slug}/${METRIC}`.toLowerCase();
      if (prevProjects[prevKey]) projects[prevKey] = prevProjects[prevKey];
      failures.push(`${slug}: ${lastErr && lastErr.message}`);
      continue;
    }

    const entry = { fetchedAt: new Date(data.fetchedAt).toISOString() };
    for (const theme of THEMES) entry[theme] = lossSvg(data, theme);
    projects[`${USER}/${slug}/${METRIC}`.toLowerCase()] = entry;
    readmeData.push(data);

    const lastStep = Math.max(...data.experiments.flatMap((e) => e.metrics.map((p) => p.index)));
    console.log(
      `已生成 ${slug}：${data.experiments.length} 个实验，最后 step ${lastStep}，` +
        `简介 ${data.description ? data.description.length + ' 字' : '空'}`
    );
  }
  if (!readmeData.length) throw new Error('没有拿到任何项目的 ' + METRIC + ' 数据');

  const meta = new Date().toISOString();
  const lines = [
    '/** 由 scripts/refresh-swanloss.js 生成，请勿手改 */',
    `module.exports = ${JSON.stringify({ fetchedAt: meta, projects }, null, 0)};`,
    '',
  ];
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, lines.join('\n'));

  if (fs.existsSync(README)) {
    const md = fs.readFileSync(README, 'utf8');
    const re = /<!-- swanlab:auto:start -->[\s\S]*?<!-- swanlab:auto:end -->/;
    if (re.test(md)) {
      const next = md.replace(re, buildReadmeBlock(readmeData));
      if (next !== md) { fs.writeFileSync(README, next); console.log('readme.md 已同步实验名 / 简介 / 曲线图'); }
      else console.log('readme.md 无变化');
    } else {
      console.warn('readme.md 里没有 <!-- swanlab:auto:start --> 标记，跳过更新');
    }
  }

  console.log(`已写入 ${path.relative(process.cwd(), OUT)}：${Object.keys(projects).length} 个项目，${fs.statSync(OUT).size} bytes` +
    (failures.length ? `；失败 ${failures.join(' | ')}` : ''));
})().catch((e) => {
  console.error('刷新 SwanLab 曲线失败：', e && e.message);
  process.exit(1);
});
