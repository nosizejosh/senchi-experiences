#!/usr/bin/env node
/**
 * Lighthouse numbers in the smoke test's log (#243): each page's runs
 * (performance, FCP, LCP, TBT, CLS), and for its middle run the scripts and
 * main-thread work that cost most and what its largest paint was, so a failing page can be read without
 * downloading the reports. Usage: node scripts/lhci-summary.mjs [.lighthouseci/reports]
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2] || '.lighthouseci/reports'
const manifestPath = join(dir, 'manifest.json')
if (!existsSync(manifestPath)) {
  console.log(`No Lighthouse manifest in ${dir}`)
  process.exit(0)
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const byUrl = new Map()
for (const run of manifest) {
  const list = byUrl.get(run.url) ?? []
  list.push(run)
  byUrl.set(run.url, list)
}
const ms = v => (v == null ? '-' : String(Math.round(v)))
for (const [url, runs] of byUrl) {
  const rows = runs.map((r) => {
    const lhr = JSON.parse(readFileSync(r.jsonPath.startsWith('/') ? r.jsonPath : join(process.cwd(), r.jsonPath), 'utf8'))
    const a = lhr.audits
    return { r, lhr, perf: Math.round((lhr.categories.performance?.score ?? 0) * 100), fcp: a['first-contentful-paint']?.numericValue, lcp: a['largest-contentful-paint']?.numericValue, tbt: a['total-blocking-time']?.numericValue, cls: a['cumulative-layout-shift']?.numericValue }
  })
  console.log(`\n${url.replace(/^https?:\/\/[^/]+/, '')}`)
  console.log(`  perf ${rows.map(x => x.perf).join('/')} | FCP ${rows.map(x => ms(x.fcp)).join('/')} | LCP ${rows.map(x => ms(x.lcp)).join('/')} | TBT ${rows.map(x => ms(x.tbt)).join('/')} | CLS ${rows.map(x => (x.cls ?? 0).toFixed(3)).join('/')}`)
  const mid = rows.find(x => x.r.isRepresentativeRun) ?? rows[0]
  const a = mid.lhr.audits
  const boot = (a['bootup-time']?.details?.items ?? []).slice(0, 5).map(i => `${String(i.url).replace(/^https?:\/\/[^/]+/, '')} ${ms(i.total)}ms`)
  const work = (a['mainthread-work-breakdown']?.details?.items ?? []).slice(0, 5).map(i => `${i.groupLabel ?? i.group} ${ms(i.duration)}ms`)
  const tasks = (a['long-tasks']?.details?.items ?? []).slice(0, 5).map(i => `${String(i.url).replace(/^https?:\/\/[^/]+/, '')} @${ms(i.startTime)} ${ms(i.duration)}ms`)
  // What the largest paint was: a late one is something the page draws after it arrives (#853)
  const node = (o) => { if (!o || typeof o !== 'object') return null; if (o.type === 'node' && (o.nodeLabel || o.snippet)) return o; for (const v of Object.values(o)) { const n = node(v); if (n) return n } return null }
  const big = node(Object.entries(a).filter(([k]) => /lcp|largest-contentful/.test(k)).map(([, v]) => v.details))
  if (big) console.log(`  largest paint: ${big.selector ?? ''} "${String(big.nodeLabel ?? big.snippet).replace(/\s+/g, ' ').slice(0, 100)}"`)
  console.log(`  scripts: ${boot.join(', ')}`)
  console.log(`  main thread: ${work.join(', ')}`)
  if (tasks.length) console.log(`  long tasks: ${tasks.join(', ')}`)
  if (mid.lhr.environment?.benchmarkIndex) console.log(`  machine benchmark: ${Math.round(mid.lhr.environment.benchmarkIndex)}`)
}
