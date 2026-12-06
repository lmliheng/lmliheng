#!/usr/bin/env node
/**
 * 把高校教师名录（labs/dist）部署到 Vercel。
 *
 * 为什么放在 lmliheng 这个仓库：VERCEL_TOKEN 只存在于本仓库的 Actions secret 里，
 * 由 .github/workflows/deploy-labs-site.yml 调用。走 Deployments API，不用 Vercel CLI：
 * 每次是一个新的不可变部署，生产域名固定指过去。
 *
 * 环境变量：VERCEL_TOKEN（必需）、VERCEL_PROJECT（默认 cn-university-ai-labs）、
 *          DIST（构建产物目录，默认 ./dist）
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const API = 'https://api.vercel.com'
const TOKEN = process.env.VERCEL_TOKEN
const NAME = process.env.VERCEL_PROJECT || 'cn-university-ai-labs'
const DIST = path.resolve(process.env.DIST || 'dist')
const EXPECTED_TEXT = '高校教师名录'

if (!TOKEN) {
  console.error('缺少 VERCEL_TOKEN')
  process.exit(1)
}
const auth = { Authorization: `Bearer ${TOKEN}` }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function walk(dir, base = '') {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const full = path.join(dir, entry.name)
    const rel = base ? `${base}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...walk(full, rel))
    else out.push({ file: rel, full })
  }
  return out
}

/** 逐个上传（带 sha1 摘要），避免把几 MB 的 base64 塞进一个请求体 */
async function upload({ file, full }) {
  const buf = fs.readFileSync(full)
  const sha = crypto.createHash('sha1').update(buf).digest('hex')
  const res = await fetch(`${API}/v2/files`, {
    method: 'POST',
    headers: { ...auth, 'x-vercel-digest': sha, 'content-type': 'application/octet-stream' },
    body: buf,
  })
  if (!res.ok) throw new Error(`上传 ${file} 失败 ${res.status}: ${(await res.text()).slice(0, 300)}`)
  return { file, sha, size: buf.length }
}

async function json(p, init = {}) {
  const res = await fetch(API + p, { ...init, headers: { ...auth, 'content-type': 'application/json', ...(init.headers || {}) } })
  const text = await res.text()
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${p} -> ${res.status}: ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : {}
}

const files = walk(DIST)
const total = files.reduce((n, f) => n + fs.statSync(f.full).size, 0)
console.log(`构建产物 ${files.length} 个文件、${(total / 1048576).toFixed(2)} MB → 项目 ${NAME}`)

const uploaded = []
for (const f of files) uploaded.push(await upload(f))
console.log(`已上传 ${uploaded.length} 个文件`)

const deployment = await json('/v13/deployments', {
  method: 'POST',
  body: JSON.stringify({
    name: NAME,
    target: 'production',
    files: uploaded,
    projectSettings: { framework: null },
  }),
})
console.log(`deployment ${deployment.id} ${deployment.url}`)

let state = deployment.readyState
for (let i = 0; i < 60 && !['READY', 'ERROR', 'CANCELED'].includes(state); i++) {
  await sleep(4000)
  const cur = await json(`/v13/deployments/${deployment.id}`)
  if (cur.readyState !== state) console.log(`  ${cur.readyState}`)
  state = cur.readyState
}
if (state !== 'READY') throw new Error(`部署未完成，最终状态 ${state}`)

const project = await json(`/v9/projects/${NAME}`)
const aliases = ((project.targets || {}).production || {}).alias || []
const domain = aliases.map((a) => (typeof a === 'string' ? a : a.domain)).find((d) => d && d.endsWith('.vercel.app'))
const base = 'https://' + (domain || `${NAME}.vercel.app`)
console.log(`生产地址 ${base}/`)

// 线上自检：首页带标题、数据集可下载、静态资源可取
const homeHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8')
const assets = [...homeHtml.matchAll(/(?:src|href)="\.?(\/assets\/[^"]+)"/g)].map((m) => m[1])
const VERIFY_PATHS = ['/', '/faculty.json', '/meta.json', ...new Set(assets)]

let ok = true
for (const p of VERIFY_PATHS) {
  const res = await fetch(base + p, { cache: 'no-store' })
  const body = await res.arrayBuffer()
  console.log(`  ${p} -> ${res.status} ${body.byteLength} bytes`)
  if (res.status !== 200 || body.byteLength === 0) ok = false
}
const home = await (await fetch(base + '/', { cache: 'no-store' })).text()
if (!home.includes(EXPECTED_TEXT)) {
  console.log(`  首页缺少「${EXPECTED_TEXT}」字样`)
  ok = false
}
const faculty = await (await fetch(base + '/faculty.json', { cache: 'no-store' })).json().catch(() => null)
const count = Array.isArray(faculty) ? faculty.length : faculty?.items?.length ?? faculty?.teachers?.length ?? 0
console.log(`  线上教师条数 ${count}`)
if (!count) ok = false
if (!ok) throw new Error('线上自检未通过')

console.log('URL=' + base)
