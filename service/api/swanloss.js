/** /api/swanloss —— SwanLab 公开项目的损失曲线卡片（SVG）。数据由 refresh-swanloss 工作流预生成，请求时只读快照，毫秒级返回 */
const THEMES = new Set(['light', 'dark', 'auto']);
const BOX = (msg) =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="860" height="80"><rect x="0.5" y="0.5" width="859" height="79" rx="10" ' +
  'fill="#ffffff" stroke="#d0d7de"/><text x="20" y="44" font-family="sans-serif" font-size="12" fill="#8b949e">' +
  msg.replace(/[<>&]/g, '') +
  '</text></svg>';

module.exports = async (req, res) => {
  const q = req.query || {};
  const theme = THEMES.has(String(q.theme)) ? String(q.theme) : 'auto';
  const user = String(q.user || 'lmliheng');
  const project = String(q.project || 'Adelie');
  const metric = String(q.metric || 'loss');

  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  try {
    const snap = require('../data/swanloss');
    const key = `${user}/${project}/${metric}`.toLowerCase();
    let entry = snap.projects && snap.projects[key];
    // 兼容旧快照：顶层直接是 lmliheng/Adelie 的 auto/light/dark
    if (!entry && key === 'lmliheng/adelie/loss' && snap.auto) entry = snap;
    if (!entry) throw new Error('这个项目还没有预生成曲线：' + user + '/' + project);
    const svg = entry[theme] || entry.auto;
    if (!svg) throw new Error('快照里没有这张图');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400');
    res.status(200).end(svg);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).end(BOX('SwanLab 曲线暂时取不到：' + (e && e.message ? e.message : 'unknown')));
  }
};
