#!/usr/bin/env node
/**
 * 取 SwanLab 的 lmliheng/Adelie loss 曲线，预渲染成三份 SVG（auto/light/dark），
 * 写进 service/data/swanloss.js（一个 CommonJS 模块，供 Vercel 函数直接 require）。
 *
 * 为什么要预生成：GitHub 的 Camo 图片代理只等几秒，在线实时拉 SwanLab（国内接口
 * 偶尔 5–8 秒）会让 README 的图变成破图；预生成后 /api/swanloss 只是读字符串，请求毫秒级返回。
 * 由 .github/workflows/refresh-swanloss.yml 每 30 分钟跑一次并在有变化时重新部署。
 */
const fs = require('fs');
const path = require('path');
const { curves } = require('../lib/swanlab');
const { lossSvg } = require('../lib/swanloss');

const OUT = path.join(__dirname, '..', 'data', 'swanloss.js');

(async () => {
  let data;
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      data = await curves('lmliheng', 'Adelie', 'loss');
      break;
    } catch (e) {
      lastErr = e;
      console.error(`第 ${i + 1} 次取 SwanLab 数据失败：${e && e.message}`);
      if (i < 2) await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (!data) throw lastErr || new Error('取不到 SwanLab 数据');

  const themes = ['auto', 'light', 'dark'];
  const lines = [
    '/** 由 scripts/refresh-swanloss.js 生成，请勿手改 */',
    `module.exports = { fetchedAt: ${JSON.stringify(new Date(data.fetchedAt).toISOString())},`,
  ];
  for (const theme of themes) {
    lines.push(`${theme}: ${JSON.stringify(lossSvg(data, theme))},`);
  }
  lines.push('};');
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, lines.join('\n') + '\n');

  const lastStep = Math.max(...data.experiments.flatMap((e) => e.metrics.map((p) => p.index)));
  console.log(
    `已写入 ${path.relative(process.cwd(), OUT)}：${data.experiments.length} 个实验，最后 step ${lastStep}，` +
      `${fs.statSync(OUT).size} bytes`
  );
})().catch((e) => {
  console.error('刷新 SwanLab 曲线失败：', e && e.message);
  process.exit(1);
});
