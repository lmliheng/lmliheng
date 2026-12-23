/**
 * 「正在做的实验」卡片：把 SwanLab 公开项目里的标量曲线（默认 loss）画成 SVG。
 * 多条实验共用一张图，颜色沿用 SwanLab 给实验配的颜色；图例里写清楚每个实验的 step 范围。
 */

const { esc, clip, svgOpen } = require('./svg');

const W = 860;
const PAD = 24;
const GX = PAD + 46;
const GW = W - GX - PAD - 8;
const GH = 196;
const MAX_POINTS = 220;

function niceStep(range, target) {
  if (!(range > 0)) return 1;
  const raw = range / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const mult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return mult * mag;
}

function fmtNum(v, step) {
  const d = step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step)));
  return Number(v.toFixed(d)).toString();
}

const fmtK = (v) => {
  if (Math.abs(v) < 1000) return String(Math.round(v));
  const k = v / 1000;
  return (Math.abs(k) >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')) + 'k';
};

const fmtInt = (v) => Number(v).toLocaleString('en-US');

const safeColor = (c, i) => (/^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : ['#528d59', '#587ad2', '#c24d46', '#9cbe5d'][i % 4]);

function downsample(points, max) {
  if (points.length <= max) return points;
  const out = [];
  for (let i = 0; i < max; i++) out.push(points[Math.round((i * (points.length - 1)) / (max - 1))]);
  return out;
}

const lossSvg = (data, theme) => {
  const exps = (data.experiments || []).filter((e) => e.metrics && e.metrics.length);
  const all = exps.flatMap((e) => e.metrics);
  const minV = Math.min(...all.map((p) => p.value));
  const maxV = Math.max(...all.map((p) => p.value));
  const minI = Math.min(...all.map((p) => p.index));
  const maxI = Math.max(...all.map((p) => p.index));
  const ySpan = maxV - minV || Math.abs(maxV) * 0.1 || 1;
  const yStep = niceStep(ySpan * 1.08, 4);
  const yLo = Math.floor((minV - ySpan * 0.04) / yStep) * yStep;
  const yHi = Math.ceil((maxV + ySpan * 0.04) / yStep) * yStep;
  const yTicks = [];
  for (let v = yLo; v <= yHi + yStep * 1e-9; v += yStep) yTicks.push(v);

  const xStep = Math.max(1, niceStep((maxI - minI) || 1, 8));
  const xTicks = [];
  for (let t = Math.ceil(minI / xStep) * xStep; t <= maxI; t += xStep) xTicks.push(t);

  // 图例：一行放不下就换行；超过 6 条只画前 6 条 + 「+N」
  const legendItems = exps.slice(0, 6).map((e, i) => ({
    color: safeColor(e.color, i),
    label: `${clip(e.name, 18)} · ${fmtK(e.metrics[0].index)}–${fmtK(e.metrics[e.metrics.length - 1].index)}`,
  }));
  const more = exps.length - legendItems.length;
  if (more > 0) legendItems.push({ color: '', label: `+${more} 个实验` });
  const estimate = (s) => [...s].reduce((w, ch) => w + (/[\u2e80-\uffff]/.test(ch) ? 11.5 : 6.3), 0);

  const legend = [];
  let lx = PAD;
  let ly = 51;
  for (const item of legendItems) {
    const width = (item.color ? 22 : 0) + estimate(item.label) + 16;
    if (lx > PAD && lx + width > W - PAD) { lx = PAD; ly += 17; }
    if (item.color) {
      legend.push(
        `<line x1="${lx}" y1="${ly}" x2="${lx + 15}" y2="${ly}" stroke="${item.color}" stroke-width="2.5" stroke-linecap="round"/>`
      );
    }
    legend.push(
      `<text x="${lx + (item.color ? 21 : 0)}" y="${ly + 0.5}" class="k-sub" font-size="11">${esc(item.label)}</text>`
    );
    lx += width;
  }

  const gy = 74 + Math.max(0, (ly - 51) / 17) * 17;
  const H = Math.round(gy + GH + 72);
  const plotBottom = gy + GH;
  const xOf = (i) => GX + ((i - minI) / (maxI - minI || 1)) * GW;
  const yOf = (v) => gy + (1 - (v - yLo) / (yHi - yLo || 1)) * GH;

  const yGrid = yTicks
    .map((v) => {
      const y = yOf(v);
      return `<line x1="${GX}" y1="${y.toFixed(1)}" x2="${GX + GW}" y2="${y.toFixed(1)}" class="k-border" stroke-width="1" opacity=".55"/>` +
        `<text x="${GX - 9}" y="${(y + 0.5).toFixed(1)}" class="k-faint" font-size="10.5" text-anchor="end">${esc(fmtNum(v, yStep))}</text>`;
    })
    .join('');

  const xGrid = xTicks
    .map((t) => {
      const x = xOf(t);
      return `<line x1="${x.toFixed(1)}" y1="${gy}" x2="${x.toFixed(1)}" y2="${plotBottom}" class="k-border" stroke-width="1" opacity=".35"/>` +
        `<text x="${x.toFixed(1)}" y="${plotBottom + 17}" class="k-faint" font-size="10.5" text-anchor="middle">${esc(fmtK(t))}</text>`;
    })
    .join('');

  const lines = exps
    .map((e, i) => {
      const pts = downsample(e.metrics, MAX_POINTS);
      const d = pts
        .map((p, j) => `${j ? 'L' : 'M'}${xOf(p.index).toFixed(1)} ${yOf(p.value).toFixed(1)}`)
        .join(' ');
      return `<path d="${d}" pathLength="1" fill="none" stroke="${safeColor(e.color, i)}" stroke-width="2" ` +
        `stroke-linejoin="round" stroke-linecap="round" class="sw-line" style="animation-delay:${80 + i * 110}ms"/>`;
    })
    .join('');

  const stamp = new Date(data.fetchedAt || Date.now())
    .toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
    .replace(/\//g, '-');

  return `${svgOpen(W, H, theme)}
<style>
  @keyframes drawIn{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
  @keyframes fadeIn{from{opacity:0}to{opacity:1}}
  .sw-line{stroke-dasharray:1;stroke-dashoffset:1;animation:drawIn 1.1s ease-out both}
</style>
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="12" class="k-bg k-border" stroke-width="1"/>
<g style="animation:fadeIn .5s ease both">
  <text x="${PAD}" y="27" class="k-fg" font-size="13" font-weight="600" letter-spacing=".3">${esc(clip(data.projectName, 34))} · ${esc(clip(data.metric, 20))}</text>
  <text x="${W - PAD}" y="27" class="k-faint" font-size="11.5" text-anchor="end">SwanLab · ${esc(clip(data.path || `${data.user}/${data.project}`, 40))} · ${exps.length} 个实验</text>
  <line x1="${PAD}" y1="38" x2="${W - PAD}" y2="38" class="k-border" stroke-width="1" opacity=".7"/>
</g>
<g style="animation:fadeIn .5s ease both;animation-delay:80ms">${legend.join('')}</g>
<g style="animation:fadeIn .6s ease both;animation-delay:120ms">
  ${yGrid}
  ${xGrid}
  <line x1="${GX}" y1="${plotBottom}" x2="${GX + GW}" y2="${plotBottom}" class="k-border" stroke-width="1"/>
  ${lines}
  <text x="${GX + GW}" y="${plotBottom + 34}" class="k-faint" font-size="10.5" text-anchor="end">step</text>
</g>
<g style="animation:fadeIn .6s ease both;animation-delay:.45s">
  <text x="${PAD}" y="${H - 15}" class="k-faint" font-size="10.5">数据实时取自 SwanLab · 更新于 ${esc(stamp)} · 最后 ${fmtInt(maxI)} 步</text>
</g>
</svg>`;
};

module.exports = { lossSvg };
