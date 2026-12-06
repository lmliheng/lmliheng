#!/usr/bin/env node
/**
 * 一次性管理脚本：列出 Vercel 项目，并按给定名字删除。
 * 删除用 DELETE /v9/projects/{id}；项目不存在时只报告、不报错。
 * 环境变量：VERCEL_TOKEN（必需）、VERCEL_DELETE（逗号分隔的项目名，可空 = 只列出）
 */
const API = 'https://api.vercel.com'
const TOKEN = process.env.VERCEL_TOKEN
const DELETE = (process.env.VERCEL_DELETE || '').split(',').map((s) => s.trim()).filter(Boolean)

if (!TOKEN) {
  console.error('缺少 VERCEL_TOKEN')
  process.exit(1)
}

async function call(p, init = {}) {
  const res = await fetch(API + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, ...(init.headers || {}) } })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}

const list = await call('/v9/projects?limit=100')
if (list.status !== 200) {
  console.error('列项目失败', list.status, JSON.stringify(list.body).slice(0, 300))
  process.exit(1)
}
const projects = list.body.projects || []
console.log(`项目数 ${projects.length}`)
for (const p of projects) {
  const alias = ((p.targets || {}).production || {}).alias || []
  console.log(`- ${p.name} | id=${p.id} | framework=${p.framework} | ${p.updatedAt} | ${alias.map((a) => (typeof a === 'string' ? a : a.domain)).join(',')}`)
}

for (const name of DELETE) {
  const p = projects.find((x) => x.name === name)
  if (!p) {
    console.log(`跳过 ${name}：项目不存在`)
    continue
  }
  const res = await call(`/v9/projects/${p.id}`, { method: 'DELETE' })
  console.log(`删除 ${name} -> HTTP ${res.status}${res.status >= 400 ? ' ' + JSON.stringify(res.body).slice(0, 200) : ''}`)
}

const after = await call('/v9/projects?limit=100')
console.log(`删除后剩余 ${(after.body.projects || []).length} 个项目：${(after.body.projects || []).map((p) => p.name).join(', ')}`)
