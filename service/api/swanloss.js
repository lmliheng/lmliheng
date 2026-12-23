/** /api/swanloss —— SwanLab 公开项目的标量曲线卡片（SVG，实时），默认 lmliheng/Adelie 的 loss */
const { curves } = require('../lib/swanlab');
const { lossSvg } = require('../lib/swanloss');

const THEMES = new Set(['light', 'dark', 'auto']);
const SAFE = /^[A-Za-z0-9._-]{1,64}$/;
const BOX = (msg) =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="860" height="80"><rect x="0.5" y="0.5" width="859" height="79" rx="10" ' +
  'fill="#ffffff" stroke="#d0d7de"/><text x="20" y="44" font-family="sans-serif" font-size="12" fill="#8b949e">' +
  msg.replace(/[<>&]/g, '') +
  '</text></svg>';

module.exports = async (req, res) => {
  const q = req.query || {};
  const theme = THEMES.has(String(q.theme)) ? String(q.theme) : 'auto';
  const user = SAFE.test(String(q.user || '')) ? String(q.user) : 'lmliheng';
  const project = SAFE.test(String(q.project || '')) ? String(q.project) : 'Adelie';
  const metric = SAFE.test(String(q.metric || '')) ? String(q.metric) : 'loss';

  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  try {
    const data = await curves(user, project, metric);
    const svg = lossSvg(data, theme);
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400');
    res.status(200).end(svg);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).end(BOX('SwanLab 曲线暂时取不到：' + (e && e.message ? e.message : 'unknown')));
  }
};
