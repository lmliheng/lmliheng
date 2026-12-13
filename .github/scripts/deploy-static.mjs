#!/usr/bin/env node
/**
 * 把一个静态构建产物目录部署到 Vercel（Deployments API，不用 Vercel CLI）。
 * 每次是新的不可变部署，项目生产域名自动指过去。
 *
 * 环境变量：
 *   VERCEL_TOKEN    必需
 *   VERCEL_PROJECT  项目名（默认 cn-university-ai-labs）
 *   DIST            构建产物目录（默认 dist）
 *   EXPECTED_TEXT   首页必须包含的文字（可选）
 *   VERIFY_PATHS    逗号分隔的线上校验路径（默认 /）
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const API = 'https://api.vercel.com'
const TOKEN = process.env.VERCEL_TOKEN
const NAME = process.env.VERCEL_PROJECT || 'cn-university-ai-labs'
const DIST = path.resolve(process.env.DIST || 'dist')
const EXPECTED = process.env.EXPECTED_TEXT || ''
const VERIFY_PATHS = (process.env.VERIFY_PATHS || '/').split(',').map((s) => s.trim()).filter(Boolean)
// 可选：显式指定自检域名（生产域名可靠时用它，避免取到受保护的项目备用域名）
const VERIFY_BASE = (process.env.VERIFY_BASE || '').replace(/\/+$/, '')

if (!TOKEN) {
  console.log('没有 VERCEL_TOKEN，跳过部署')
  process.exit(0)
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
console.log(`产物 ${files.length} 个文件、${(total / 1048576).toFixed(2)} MB → ${NAME}`)

const uploaded = []
for (const f of files) uploaded.push(await upload(f))
console.log(`已上传 ${uploaded.length} 个文件`)

const deployment = await json('/v13/deployments', {
  method: 'POST',
  body: JSON.stringify({
    name: NAME,
    target: 'production',
    files: uploaded,
    // cleanUrls 由产物根目录的 vercel.json 提供（projectSettings 不接受该字段）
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
const domains = aliases.map((a) => (typeof a === 'string' ? a : a.domain)).filter(Boolean)
const domain = domains.find((d) => d === `${NAME}.vercel.app`) || domains.find((d) => d.endsWith('.vercel.app'))
const base = VERIFY_BASE || 'https://' + (domain || `${NAME}.vercel.app`)
console.log(`生产地址 ${base}/`)

let ok = true
for (const p of VERIFY_PATHS) {
  const res = await fetch(base + p, { cache: 'no-store' })
  const body = await res.arrayBuffer()
  console.log(`  ${p} -> ${res.status} ${body.byteLength} bytes`)
  if (res.status !== 200 || body.byteLength === 0) ok = false
}
if (EXPECTED) {
  const home = await (await fetch(base + '/', { cache: 'no-store' })).text()
  if (!home.includes(EXPECTED)) {
    console.log(`  首页缺少「${EXPECTED}」`)
    ok = false
  }
}
if (!ok) throw new Error('线上自检未通过')
console.log('URL=' + base)
