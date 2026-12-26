/**
 * 从 SwanLab 的公共接口取一个公开项目里某个标量的全部实验曲线（默认 loss）。
 * 两步请求：公开视图里的实验列表 → 标量表数据（首次/异常时才查项目元信息）。
 * 进程内缓存 5 分钟（配合 CDN 的 s-maxage）。
 *
 * 实现上的几个坑（2026-12-23 实测）：
 *   · Node fetch / 单 IP 的 https 打 swanlab.cn 会间歇 522 或卡 5–8 秒；swanlab.cn 有
 *     两个 A 记录（43.169.13.135 / 43.169.14.135），后一个经常慢半拍，这里每次重试换一个 IP。
 *   · 标量响应 220KB，服务端支持 gzip，带上 Accept-Encoding 后只有 57KB，快一倍多。
 */

const https = require('https');
const zlib = require('zlib');
const dns = require('dns');

const BASE = 'https://swanlab.cn';
const TTL = 5 * 60 * 1000;
// 只被刷新脚本（GitHub Actions / 手动）调用，接口本身读预生成快照，所以预算可以放宽：
// GitHub runner 到 swanlab.cn 实测单次要 5–6 秒（大响应更久），9 秒预算会被 5 秒单次超时卡死。
const BUDGET_MS = 45000;
const cache = new Map();
const dnsCache = new Map();
const FALLBACK = ['#528d59', '#587ad2', '#c24d46', '#9cbe5d', '#b07aa1', '#d08c3a'];

// 常用项目的元信息提示：省掉一次最慢的 /api/project 请求；失效（404）时会自动回查
const HINTS = {
  'lmliheng/adelie': { projectId: '54swgnjyyppr1gyo8zmlz', view: '1zoc72' },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function resolveIps(hostname) {
  const hit = dnsCache.get(hostname);
  if (hit && Date.now() - hit.at < TTL) return hit.ips;
  try {
    const all = await dns.promises.lookup(hostname, { all: true, family: 4 });
    const ips = [...new Set(all.map((a) => a.address))];
    if (ips.length) dnsCache.set(hostname, { at: Date.now(), ips });
    return ips;
  } catch {
    return [];
  }
}

function requestOnce(ip, u, method, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    const headers = {
      Accept: 'application/json',
      'Accept-Encoding': 'gzip, deflate',
      'User-Agent': 'lmliheng-profile-service',
      Origin: BASE,
      Referer: BASE + '/',
    };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = payload.length;
    }
    const opts = {
      protocol: u.protocol,
      hostname: ip || u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      method: method || 'GET',
      headers,
    };
    if (ip) {
      opts.servername = u.hostname;
      opts.headers = { ...headers, Host: u.hostname };
    }
    let settled = false;
    const done = (fn, v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(v);
    };
    const req = https.request(opts, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (d) => {
        size += d.length;
        if (size > 4 * 1024 * 1024) {
          req.destroy();
          done(reject, new Error('SwanLab 响应过大'));
          return;
        }
        chunks.push(d);
      });
      res.on('end', () => {
        let raw = Buffer.concat(chunks);
        try {
          const enc = String(res.headers['content-encoding'] || '').toLowerCase();
          if (enc === 'gzip') raw = zlib.gunzipSync(raw);
          else if (enc === 'deflate') raw = zlib.inflateSync(raw);
          else if (enc === 'br') raw = zlib.brotliDecompressSync(raw);
          done(resolve, { status: res.statusCode || 0, text: raw.toString('utf8') });
        } catch (e) {
          done(reject, new Error('SwanLab 响应解压失败：' + e.message));
        }
      });
      res.on('error', (e) => done(reject, e));
    });
    const timer = setTimeout(() => {
      req.destroy();
      done(reject, new Error('SwanLab 请求超时'));
    }, Math.max(500, timeoutMs));
    req.on('error', (e) => done(reject, e));
    if (payload) req.write(payload);
    req.end();
  });
}

async function getJson(url, init, deadline) {
  const u = new URL(url);
  const method = (init && init.method) || 'GET';
  const payload = init && init.body != null ? Buffer.from(init.body) : null;
  const ips = await resolveIps(u.hostname);
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    const left = deadline - Date.now();
    if (left <= 300) break;
    const ip = ips.length ? ips[attempt % ips.length] : '';
    // 每次重试换一个 IP；只有 1 个解析结果时还是它
    try {
      const res = await requestOnce(ip, u, method, payload, Math.min(20000, left));
      if (res.status >= 200 && res.status < 300) {
        // 204 / 空响应按空结果处理（刚启动的实验还没有标量数据时，标量接口会回 204）
        if (res.status === 204 || !String(res.text || '').trim()) return null;
        try {
          return JSON.parse(res.text);
        } catch {
          throw new Error('SwanLab 返回了无法解析的响应');
        }
      }
      lastErr = new Error('SwanLab ' + res.status + (res.text ? ': ' + res.text.slice(0, 120) : ''));
      // 4xx 重试也没用，直接抛
      if (res.status >= 400 && res.status < 500 && res.status !== 429) throw lastErr;
    } catch (e) {
      lastErr = e;
      if (/^SwanLab 4\d\d/.test(String(e && e.message))) throw e;
    }
    await sleep(200);
  }
  throw lastErr || new Error('SwanLab 请求超时');
}

const cleanMetrics = (list) =>
  (Array.isArray(list) ? list : [])
    .map((p) => ({ index: Number(p && p.index), value: Number(p && p.data) }))
    .filter((p) => Number.isFinite(p.index) && Number.isFinite(p.value))
    .sort((a, b) => a.index - b.index);

async function fetchExperiments(user, project, meta, deadline) {
  const view = Array.isArray(meta.viewIndex) && meta.viewIndex[0];
  if (!view) throw new Error('项目没有公开视图：' + user + '/' + project);
  const raw = await getJson(
    `${BASE}/api/views/${encodeURIComponent(user)}/${encodeURIComponent(project)}/${encodeURIComponent(view)}/experiments`,
    { method: 'POST', body: JSON.stringify({ filters: [], sorts: [] }) },
    deadline
  );
  const list = (Array.isArray(raw) ? raw : []).filter((e) => e && e.cuid).slice(0, 12);
  if (!list.length) {
    const err = new Error('项目里还没有实验：' + user + '/' + project);
    err.noData = true;
    throw err;
  }
  return list;
}

async function getText(url) {
  const u = new URL(url);
  const ips = await resolveIps(u.hostname);
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await requestOnce(ips.length ? ips[attempt % ips.length] : '', u, 'GET', null, 20000);
      if (res.status >= 200 && res.status < 300) return res.text;
      lastErr = new Error('SwanLab ' + res.status);
      if (res.status >= 400 && res.status < 500 && res.status !== 429) throw lastErr;
    } catch (e) {
      lastErr = e;
      if (/^SwanLab 4\d\d/.test(String(e && e.message))) throw e;
    }
    await sleep(200);
  }
  throw lastErr || new Error('SwanLab 页面取不到');
}

// 用户主页上的公开项目列表（新开一个项目后不用改代码，跟着主页一起被发现）
async function listProjects(user) {
  const html = await getText(`${BASE}/@${encodeURIComponent(user)}`);
  const found = new Map();
  const re = new RegExp(`/@${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([A-Za-z0-9_-]+)`, 'gi');
  let m;
  while ((m = re.exec(html))) {
    const slug = m[1];
    if (slug && slug.toLowerCase() !== 'settings' && !found.has(slug.toLowerCase())) found.set(slug.toLowerCase(), slug);
  }
  if (!found.size) throw new Error('SwanLab 主页上没有找到公开项目：' + user);
  return [...found.values()];
}

// 不同项目给 loss 起的名字不一样（Adelie 用 loss，Adelie2 用 train/loss 等）：
// 从项目的标量键列表里挑出最贴近请求指标的那个；查不到就按原指标名请求。
async function resolveMetricKey(user, project, metric, deadline) {
  try {
    const list = await getJson(
      `${BASE}/api/projects/${encodeURIComponent(user)}/${encodeURIComponent(project)}/series?type=FLOAT&size=455&order=asc`,
      null,
      deadline
    );
    const keys = (Array.isArray(list) ? list : []).map((s) => (s && s.key ? String(s.key) : '')).filter(Boolean);
    if (!keys.length) return metric;
    const want = metric.toLowerCase();
    const exact = keys.find((k) => k.toLowerCase() === want);
    if (exact) return exact;
    const underTrain = keys.find((k) => k.toLowerCase() === `train/${want}`);
    if (underTrain) return underTrain;
    const leaf = (k) => k.split('/').pop().toLowerCase();
    const sameLeaf = keys
      .filter((k) => leaf(k) === want && !/^(val|test)/i.test(k))
      .sort((a, b) => a.length - b.length);
    if (sameLeaf.length) return sameLeaf[0];
    const tail = keys.find((k) => k.toLowerCase().endsWith(`/${want}`));
    if (tail) return tail;
  } catch { /* 查不到键列表就按原指标名请求 */ }
  return metric;
}

async function fetchCurves(user, project, metric) {
  const deadline = Date.now() + BUDGET_MS;
  const hint = HINTS[`${user}/${project}`.toLowerCase()];
  let meta = hint
    ? { cuid: hint.projectId, viewIndex: [hint.view], path: user + '/' + project, name: project, hinted: true }
    : await getJson(`${BASE}/api/project/${encodeURIComponent(user)}/${encodeURIComponent(project)}`, null, deadline);
  if (!meta || !meta.cuid) throw new Error('项目不存在或未公开：' + user + '/' + project);
  // HINTS 只省掉项目元信息的请求；简介要跟着 SwanLab 自动走，单独补一次（失败不影响曲线）
  if (meta.hinted && meta.description === undefined) {
    try {
      const full = await getJson(
        `${BASE}/api/project/${encodeURIComponent(user)}/${encodeURIComponent(project)}`,
        null,
        deadline
      );
      if (full && full.cuid) meta = { ...meta, description: full.description || '' };
    } catch { meta.description = ''; }
  }

  let list;
  try {
    list = await fetchExperiments(user, project, meta, deadline);
  } catch (e) {
    if (!meta.hinted) throw e;
    // 提示的 projectId / view 过期了：回查项目元信息再试一次
    const fresh = await getJson(
      `${BASE}/api/project/${encodeURIComponent(user)}/${encodeURIComponent(project)}`,
      null,
      deadline
    );
    if (!fresh || !fresh.cuid) throw new Error('项目不存在或未公开：' + user + '/' + project);
    meta = fresh;
    list = await fetchExperiments(user, project, meta, deadline);
  }

  const metricKey = await resolveMetricKey(user, project, metric, deadline);
  const rows = await getJson(
    `${BASE}/api/house/metrics/scalar`,
    {
      method: 'POST',
      body: JSON.stringify({
        projectId: meta.cuid,
        columns: list.map((e) => ({
          experimentId: e.cuid,
          key: metricKey,
          rootProId: meta.cuid,
          rootExpId: e.cuid,
        })),
        range: [0, 0],
        xType: 'step',
      }),
    },
    deadline
  );
  const byExp = new Map((Array.isArray(rows) ? rows : []).map((r) => [r && r.experimentId, r && r.metrics]));
  const experiments = list
    .map((e, i) => ({
      id: e.cuid,
      name: e.name || e.slug || String(e.cuid).slice(0, 6),
      description: e.description || '',
      state: e.state || '',
      color: (Array.isArray(e.colors) && e.colors[0]) || FALLBACK[i % FALLBACK.length],
      createdAt: e.createdAt || null,
      metrics: cleanMetrics(byExp.get(e.cuid)),
    }))
    .filter((e) => e.metrics.length)
    .sort((a, b) => a.metrics[0].index - b.metrics[0].index);
  if (!experiments.length) {
    const err = new Error(`实验里还没有 ${metric} 数据`);
    err.noData = true;
    throw err;
  }
  return {
    user,
    project,
    path: meta.path || user + '/' + project,
    projectName: meta.name || project,
    description: meta.description || '',
    metric,
    fetchedAt: Date.now(),
    experiments,
  };
}

// 只要项目本身的名字和简介（新项目还没有实验数据时，readme 先用它占位）
async function projectInfo(user, project) {
  const deadline = Date.now() + BUDGET_MS;
  const meta = await getJson(`${BASE}/api/project/${encodeURIComponent(user)}/${encodeURIComponent(project)}`, null, deadline);
  if (!meta || !meta.cuid) throw new Error('项目不存在或未公开：' + user + '/' + project);
  return {
    user,
    project,
    projectName: meta.name || project,
    description: meta.description || '',
  };
}

async function curves(user, project, metric) {
  const key = `${user}/${project}/${metric}`.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const data = await fetchCurves(user, project, metric);
  cache.set(key, { at: Date.now(), data });
  return data;
}

module.exports = { curves, listProjects, projectInfo, TTL };
