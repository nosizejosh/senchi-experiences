#!/usr/bin/env node
/**
 * Three open-source scanners in one command (#1115, D27): committed secrets
 * (Betterleaks), risky code patterns (Opengrep) and known flaws in our
 * dependencies (OSV-Scanner). Who makes them, their licences and what to do
 * with a finding: docs/code/16-security-baseline.md, "The security scans".
 *
 *   node scripts/security-scan.mjs                        everything, listed here
 *   node scripts/security-scan.mjs --since origin/develop what this branch adds
 *   node scripts/security-scan.mjs --self-test            each scanner finds a planted flaw
 *   node scripts/security-scan.mjs --out report.json      the weekly scan job (self-test first)
 *   node scripts/security-scan.mjs --issue report.json    the weekly report job: one issue, new findings only
 *                                       [--dry-run]       print that issue instead
 *
 * scripts/ready.mjs runs the --since scan. Only what is committed is scanned.
 * Node, git, curl and tar are all it needs (Windows has the last two), so the
 * weekly job installs no packages. A scanner that can't run is reported, never
 * passed over. A secret's value is never printed, kept or sent anywhere.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { doorsOpened } from './pr-guard.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const CACHE = resolve(HERE, '../.cache/security-scan')

/** Each tool at one exact version, each file by its sha256: a file that differs is never run */
export const TOOLS = {
  betterleaks: {
    version: '2.0.3',
    from: 'https://github.com/betterleaks/betterleaks/releases/download/v2.0.3/',
    bin: 'betterleaks',
    files: {
      'linux-x64': ['betterleaks_2.0.3_linux_x64.tar.gz', '08300905d9c526a19712779ba05084a734ed9fdcc633da72a8ec4a708a6ba2ac'],
      'linux-arm64': ['betterleaks_2.0.3_linux_arm64.tar.gz', '8790663ed57553f56aa8b750773c745fc900a5bf88055a224317fea37f096927'],
      'darwin-arm64': ['betterleaks_2.0.3_darwin_arm64.tar.gz', '66b4ee570aeb0a8183503c89f39c5f619a526756ddc07ceaf67e7903754b7fce'],
      'win32-x64': ['betterleaks_2.0.3_windows_x64.zip', '16a54819cfa171e42f71ff2814ae88c4bd6d29761b53d2c62b0d0b50f059b2f6']
    }
  },
  opengrep: {
    version: '2.2.0',
    from: 'https://github.com/opengrep/opengrep/releases/download/v2.2.0/',
    bin: 'opengrep',
    files: {
      'linux-x64': ['opengrep_linux_x86', 'c5c4eaa125fb86348107e90faedee4fb8dfcd69b02eede3d035a7dd798e73a74'],
      'linux-arm64': ['opengrep_linux_aarch64', '135a399a546e555f386dec49fd66ccd4a569245d0e304b0109974c98d97470ca'],
      'darwin-arm64': ['opengrep_osx_arm64', 'd7883ca87e3f6370cf3c86719ac478c688bbc91a6a959b52ed513b4e55f26618'],
      'win32-x64': ['opengrep_windows_x86.zip', '2e48572b683226f2ee4aa76dfc00e58118499e133a595c8bd2dd86c7aeac940c']
    }
  },
  'osv-scanner': {
    version: '2.8.1',
    from: 'https://github.com/google/osv-scanner/releases/download/v2.8.1/',
    bin: 'osv-scanner',
    files: {
      'linux-x64': ['osv-scanner_linux_amd64', '57f5f728d1d2e5fe74c38e9e900d3ce707316b206360cfc3a798eb997d183b1f'],
      'linux-arm64': ['osv-scanner_linux_arm64', '883a9bd165b837e92a745ec87d7a307d663420009f553d1a78415a399a7d63fc'],
      'darwin-arm64': ['osv-scanner_darwin_arm64', '93c32a5854767fe0d99a5065ee082d9d9f62a20499b3dae2d0d7d21e62d84fe5'],
      'win32-x64': ['osv-scanner_windows_amd64.exe', 'aa70d283726977941ff7a0f227601f763b359b68d81f24e8514e7fe7b90809af']
    }
  }
}

/**
 * Semgrep's rules at one commit, fetched on each machine and never copied into
 * the repository: their licence allows our own use, not passing them on. git
 * checks what it fetched against the commit's hash.
 */
export const RULES = {
  repo: 'https://github.com/semgrep/semgrep-rules',
  commit: 'bcee624f7732fd29d7fea9a3256a4aa9d3a9bbe3',
  folders: ['javascript', 'typescript', 'html', 'bash', 'yaml/github-actions', 'package_managers', 'problem-based-packs']
}

/** Limits on what is reported. Not business rules (D267): nothing in the app reads them, and git is their history */
export const LIMITS = {
  /** 'low' to 'high'. Below it is counted, not listed: on 28 Dec 2026 'low' added 92 test passwords and tokens and 85 patterns, mostly in our own checks */
  confidence: 'medium',
  /** 1 to 100 findings an issue: GitHub cuts an issue at 65,536 characters. The rest come the week after */
  listed: 50
}

export const LABEL = 'security-scan'
const LEVELS = ['low', 'medium', 'high']
const hash = s => createHash('sha256').update(s).digest('hex').slice(0, 16)

/** Whether a finding is sure enough to list. One that doesn't say how sure it is, is */
export function sure (confidence, least = LIMITS.confidence) {
  const at = LEVELS.indexOf(String(confidence ?? '').toLowerCase())
  return at < 0 || at >= LEVELS.indexOf(least)
}

/** What a scanner may see of our environment: what a program needs to start and reach the network, by name. So no key of ours, and no setting that could send a found secret to be tried */
export function scannerEnv (env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => /^(PATH|PATHEXT|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|SYSTEMROOT|WINDIR|COMSPEC|TMPDIR|TEMP|TMP|LANG|LC_ALL|(HTTPS?|NO|ALL)_PROXY|SSL_CERT_(FILE|DIR)|OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY)$/i.test(k)))
}

function run (cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], ...opts })
  if (r.error) throw r.error
  return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
function must (cmd, args, opts) {
  const r = run(cmd, args, opts)
  if (r.status !== 0) throw new Error(`${cmd} ${args[0]} stopped with ${r.status}: ${lastLine(r.err || r.out)}`)
  return r.out
}
/** One of the three scanners, with nothing of ours in its environment */
const scanner = (name, args, opts) => run(install(name), args, { env: scannerEnv(process.env), ...opts })
const lastLine = s => String(s).trim().split(/\r?\n/).pop()?.slice(0, 200) ?? ''
const git = (repo, ...args) => must('git', ['-C', repo, ...args]).trim()
const json = file => JSON.parse(readFileSync(file, 'utf8'))

/** A tool, downloaded once, and checked against its sha256 every time before it runs */
export function install (name, { platform = `${process.platform}-${process.arch}`, cache = CACHE, tools = TOOLS } = {}) {
  const tool = tools[name]
  const [file, sha] = tool.files[platform] ?? []
  if (!file) throw new Error(`${name} has no pinned build for ${platform}`)
  const dir = join(cache, `${name}-${sha.slice(0, 12)}`)
  const got = join(dir, file)
  mkdirSync(dir, { recursive: true })
  if (!existsSync(got)) {
    must('curl', ['-sSfL', '--proto', '=https', '--retry', '2', '-o', `${got}.part`, tool.from + file])
    renameSync(`${got}.part`, got)
  }
  const is = createHash('sha256').update(readFileSync(got)).digest('hex')
  if (is !== sha) {
    rmSync(dir, { recursive: true, force: true })
    throw new Error(`${file} isn't the pinned file (sha256 ${is.slice(0, 12)}…, expected ${sha.slice(0, 12)}…): not run`)
  }
  if (!/\.(zip|tar\.gz)$/.test(file)) {
    chmodSync(got, 0o755)
    return got
  }
  const bin = join(dir, platform.startsWith('win32') ? `${tool.bin}.exe` : tool.bin)
  must('tar', ['-xf', got, '-C', dir])
  return bin
}

function rules () {
  const dir = join(CACHE, 'semgrep-rules')
  const at = () => existsSync(join(dir, '.git')) && run('git', ['-C', dir, 'rev-parse', 'HEAD']).out.trim() === RULES.commit
  if (!at()) {
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    git(dir, 'init', '-q')
    git(dir, 'fetch', '-q', '--depth', '1', RULES.repo, RULES.commit)
    git(dir, 'checkout', '-q', RULES.commit)
    if (!at()) throw new Error('Semgrep\'s rules aren\'t at the pinned commit')
  }
  return dir
}

/** Betterleaks' report as findings: one per secret, named by the first place it is in, never by its value */
export function secretFindings (report, least) {
  const groups = new Map()
  const unsure = new Set()
  let lower = 0
  for (const f of report.findings ?? []) {
    if (!sure(f.confidence, least)) {
      lower++
      unsure.add(`${f.rule_id} at ${f.location?.path}:${f.location?.start_line}`)
      continue
    }
    const key = `${f.rule_id}|${f.match?.fingerprint}`
    groups.set(key, [...(groups.get(key) ?? []), { path: f.location?.path ?? '', line: f.location?.start_line ?? 0, commit: f.attributes?.['git.sha'] ?? '', at: f.attributes?.['git.committer_date'] ?? '', rule: f.rule_id, confidence: f.confidence }])
  }
  const findings = [...groups.values()].map((places) => {
    places.sort((a, b) => a.at.localeCompare(b.at) || a.commit.localeCompare(b.commit) || a.path.localeCompare(b.path) || a.line - b.line)
    const { rule, commit, path, line, confidence } = places[0]
    return { scan: 'secrets', id: `s-${hash([rule, commit, path, line].join('|'))}`, rule, commit, path, line, confidence, places: places.length, severity: 'high' }
  })
  return { findings, lower, unsure: [...unsure] }
}

/**
 * Keeps a finding in a merge only when the merge itself wrote the line. A merge
 * is told as all it brings in, so a branch would answer for what develop had.
 * `read(commit, path)` is a file's lines, or null; `parents(commit)` its parents
 */
export function ownLines (findings, parents, read) {
  return findings.filter((f) => {
    const [commit, path] = [f.attributes?.['git.sha'], f.location?.path]
    const from = parents(commit)
    if (from.length < 2) return true
    const line = read(commit, path)?.[f.location.start_line - 1]
    // Not a line of a file as it stands: keep it
    return line == null || !from.some(p => read(p, path)?.includes(line))
  })
}

function scanSecrets (repo, work, since) {
  // A clone cut short would look at less and find nothing
  if (git(repo, 'rev-parse', '--is-shallow-repository') === 'true') throw new Error('this clone is shallow, so commits are missing: git fetch --unshallow')
  const range = since && `${since}..HEAD`
  const out = join(work, 'secrets.json')
  // What a merge itself adds, as when a clash is settled, is left out unless asked for
  const r = scanner('betterleaks', ['git', repo, '--config', join(HERE, 'security-secrets.toml'), '--redact', '--silent', '--no-banner', '--no-color', '--log-level', 'error', '--exit-code', '0', '--include', 'merges', '-o', out, ...(range ? ['--revision', range] : [])])
  if (r.status !== 0) throw new Error(`betterleaks stopped with ${r.status}: ${lastLine(r.err)}`)
  const once = (go, kept = new Map()) => (...key) => kept.get(key.join('\0')) ?? kept.set(key.join('\0'), go(...key)).get(key.join('\0'))
  const report = json(out)
  report.findings = ownLines(report.findings ?? [], once(c => git(repo, 'rev-list', '--parents', '-n', '1', c).split(' ').slice(1)), once((c, path) => {
    const r = run('git', ['-C', repo, 'show', `${c}:${path}`])
    return r.status === 0 ? r.out.split(/\r?\n/) : null
  }))
  return secretFindings(report)
}

/** A Vue file's script as TypeScript, every line where it was: Opengrep no longer reads .vue */
export function vueScript (source) {
  let inside = false
  let any = false
  const lines = String(source).split(/\r?\n/).map((line) => {
    if (inside && /^\s*<\/script\s*>/i.test(line)) { inside = false; return '' }
    if (!inside && /^\s*<script\b[^>]*[^/]?>\s*$/i.test(line)) { inside = any = true; return '' }
    return inside ? line : ''
  })
  return any ? lines.join('\n') : null
}

function vueScripts (dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name)
    if (e.isDirectory()) vueScripts(path)
    else if (e.isFile() && e.name.endsWith('.vue')) {
      const script = vueScript(readFileSync(path, 'utf8'))
      if (script != null) writeFileSync(`${path}.ts`, script)
    }
  }
}

const CODE = /\.([cm]?[jt]s|vue|ya?ml|sh|html?|json)$/

/** Files of a commit, written out to scan. `only` keeps those paths, and skips what the commit doesn't have */
function tree (repo, ref, dir, only) {
  mkdirSync(dir, { recursive: true })
  const all = git(repo, 'ls-tree', '-r', '-z', '--name-only', ref).split('\0').filter(f => CODE.test(f) && !f.startsWith('docs/'))
  const files = only ? all.filter(f => only.includes(f)) : all
  if (!files.length) return 0
  const tar = `${dir}.tar`
  git(repo, '--literal-pathspecs', 'archive', '--format=tar', '-o', tar, ref, ...(only ? ['--', ...files] : []))
  must('tar', ['-xf', tar, '-C', dir])
  rmSync(tar)
  vueScripts(dir)
  return files.length
}

/** Opengrep's report as findings, for the files under `under`: security rules only, named by rule, file and line of code, so moving a line isn't news */
export function codeFindings (report, under, lineOf, least) {
  const seen = new Map()
  const findings = []
  let lower = 0
  // It ends well after reading only part of a file, or none of it
  const partial = new Set((report.errors ?? []).map(e => String(e.path ?? '').replace(/\\/g, '/')).filter(f => f.startsWith(`${under}/`))).size
  const sorted = [...(report.results ?? [])].sort((a, b) => a.path.localeCompare(b.path) || a.start.line - b.start.line)
  for (const r of sorted) {
    const file = r.path.replace(/\\/g, '/')
    const meta = r.extra?.metadata ?? {}
    if (!file.startsWith(`${under}/`) || meta.category !== 'security') continue
    if (!sure(meta.confidence, least)) { lower++; continue }
    const ours = /(^|\.)ours-/.test(r.check_id)
    const rule = r.check_id.replace(/^.*semgrep-rules\./, '').replace(/^.*(?=ours-)/, '')
    const path = file.slice(under.length + 1).replace(/\.vue\.ts$/, '.vue')
    const key = [rule, path, String(lineOf(file, r.start.line) ?? '').trim()].join('|')
    const n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    findings.push({
      scan: 'code', id: `c-${hash(`${key}|${n}`)}`, rule, path, line: r.start.line, places: 1,
      severity: { ERROR: 'high', WARNING: 'moderate' }[r.extra.severity] ?? 'low',
      confidence: String(meta.confidence ?? 'medium').toLowerCase(),
      // Semgrep's own words stay out: its licence doesn't let us pass them on
      ...(ours && { words: r.extra.message })
    })
  }
  return { findings, lower, partial }
}

function scanCode (repo, work, since) {
  const only = since && git(repo, 'diff', '-z', '--name-only', '--diff-filter=ACMR', `${since}...HEAD`).split('\0').filter(Boolean)
  const files = tree(repo, 'HEAD', join(work, 'head'), only)
  if (!files) return { findings: [], lower: 0, partial: 0 }
  if (since) tree(repo, git(repo, 'merge-base', since, 'HEAD'), join(work, 'base'), only)
  const out = join(work, 'code.json')
  // In place of its own list, which leaves out folders of ours such as layers/themes/build
  writeFileSync(join(work, '.semgrepignore'), 'tests/\n')
  const from = rules()
  // It exits 0 with findings or without; anything else is a scan that didn't finish
  const r = scanner('opengrep', ['scan', ...RULES.folders.flatMap(f => ['--config', join(from, f)]), '--config', join(HERE, 'security-rules.yml'), '--json', '--output', out, '--quiet', '--max-target-bytes', '0', '.'], { cwd: work })
  if (r.status !== 0) throw new Error(`opengrep stopped with ${r.status}: ${lastLine(r.err)}`)
  const report = json(out)
  const texts = new Map()
  const lineOf = (file, n) => {
    if (!texts.has(file)) texts.set(file, readFileSync(join(work, file), 'utf8').split(/\r?\n/))
    return texts.get(file)[n - 1]
  }
  const head = codeFindings(report, 'head', lineOf)
  const before = new Set(codeFindings(report, 'base', lineOf).findings.map(f => f.id))
  return { findings: head.findings.filter(f => !before.has(f.id)), lower: head.lower, partial: head.partial }
}

const band = score => !score ? 'unknown' : score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'moderate' : 'low'

const numbers = v => String(v).split(/[-+]/)[0].split('.').map(Number)
const older = (a, b) => {
  const [x, y] = [numbers(a), numbers(b)]
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0)
  return false
}

/**
 * Whether an advisory's own words put this version outside it. GitHub writes
 * "Nuxt 3, never fixed" as a range with no end, and its end ("< 4.0.0") in a
 * note OSV-Scanner doesn't read, so it names Nuxt 4 for every flaw Nuxt 3
 * keeps. Only when every range is plainly not ours; anything unclear stays, a
 * version before a release (2.0.0-rc.1) included.
 */
export function outside (affected, name, version) {
  const ours = (affected ?? []).filter(a => a.package?.name === name)
  if (!/^\d+(\.\d+)*$/.test(version)) return false
  return ours.length > 0 && ours.every((a) => {
    const end = String(a.database_specific?.last_known_affected_version_range ?? '').match(/^(<=?)\s*(\d+(?:\.\d+)*)$/)
    if (a.versions?.includes(version) || !(a.versions?.length || a.ranges?.length)) return false
    return (a.ranges ?? []).every(({ events = [] }) => {
      const at = k => events.filter(e => e[k] != null).map(e => e[k])
      const [from, fixed, last] = [at('introduced'), at('fixed'), at('last_affected')]
      if (from.length !== 1 || fixed.length > 1 || last.length) return false
      if (older(version, from[0])) return true
      if (fixed.length) return !older(version, fixed[0])
      return !!end && (end[1] === '<' ? !older(version, end[2]) : older(end[2], version))
    })
  })
}

/** OSV-Scanner's report as findings: one per flaw, with every package it is in. Named without versions, so a newer one with the same flaw isn't news */
export function dependencyFindings (report) {
  const flaws = new Map()
  let lower = 0
  for (const p of (report.results ?? []).flatMap(r => r.packages ?? [])) {
    for (const g of p.groups ?? []) {
      const names = [...g.ids, ...(g.aliases ?? [])]
      const id = names.filter(i => i.startsWith('GHSA-')).sort()[0] ?? [...g.ids].sort()[0]
      const told = (p.vulnerabilities ?? []).filter(x => g.ids.includes(x.id))
      const v = told.find(x => x.id === id) ?? told[0] ?? {}
      if (told.length === g.ids.length && told.every(x => outside(x.affected, p.package.name, p.package.version))) { lower++; continue }
      const fixed = told.flatMap(x => x.affected ?? []).filter(a => a.package?.name === p.package.name).flatMap(a => (a.ranges ?? []).flatMap(r => (r.events ?? []).map(e => e.fixed))).filter(Boolean)
      const f = flaws.get(id) ?? { rule: id, words: v.summary ?? '', score: 0, packages: [], dev: true, fixed: [] }
      f.score = Math.max(f.score, Number(g.max_severity) || 0)
      f.packages.push(`${p.package.name} ${p.package.version}`)
      f.dev &&= (p.dependency_groups ?? []).includes('dev')
      f.fixed.push(...fixed)
      flaws.set(id, f)
    }
  }
  return {
    lower,
    findings: [...flaws.values()].map(({ score, packages, fixed, ...f }) => {
      const names = [...new Set(packages)].sort()
      return { scan: 'dependencies', id: `d-${hash([f.rule, ...new Set(names.map(n => n.replace(/ [^ ]+$/, '')))].join('|'))}`, path: 'package-lock.json', line: 0, places: 1, severity: band(score), packages: names, fixed: [...new Set(fixed)], ...f }
    })
  }
}

function scanDependencies (repo, work, since) {
  const lock = (ref, name) => {
    const dir = join(work, name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package-lock.json'), git(repo, 'show', `${ref}:package-lock.json`))
    // 0 is none found, 1 is some; anything else is no answer
    const out = join(dir, 'report.json')
    const local = process.env.OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY ? ['--offline-vulnerabilities'] : []
    const r = scanner('osv-scanner', ['scan', 'source', '--no-resolve', '--all-vulns', ...local, '-L', join(dir, 'package-lock.json'), '--format', 'json', '--output-file', out])
    if (r.status > 1 || r.status == null) throw new Error(`osv-scanner stopped with ${r.status}: ${lastLine(r.err || r.out)}`)
    return dependencyFindings(json(out))
  }
  if (!since) return lock('HEAD', 'lock')
  const base = git(repo, 'merge-base', since, 'HEAD')
  if (run('git', ['-C', repo, 'diff', '--quiet', base, 'HEAD', '--', 'package-lock.json']).status === 0) return { findings: [], lower: 0, skipped: 'package-lock.json is unchanged' }
  const before = new Set(lock(base, 'lock-base').findings.map(f => f.id))
  const head = lock('HEAD', 'lock')
  return { ...head, findings: head.findings.filter(f => !before.has(f.id)) }
}

const SCANS = { secrets: scanSecrets, code: scanCode, dependencies: scanDependencies }

/** The three scans of a repository. `since` keeps what the commits after it add. One that can't run doesn't stop the others */
export function scan ({ repo = process.cwd(), since = null } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'security-scan-'))
  try {
    const scans = {}
    for (const [name, go] of Object.entries(SCANS)) {
      const dir = join(work, name)
      mkdirSync(dir)
      try { scans[name] = go(repo, dir, since) }
      catch (e) { scans[name] = { findings: [], lower: 0, failed: String(e.message).slice(0, 300) } }
    }
    return { commit: git(repo, 'rev-parse', 'HEAD'), scans }
  }
  finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** A throwaway repository with one flaw for each scanner, put together here so that this file holds none */
function plant (dir) {
  mkdirSync(join(dir, 'app'), { recursive: true })
  const letters = createHash('sha256').update('planted').digest('hex').slice(0, 40)
  writeFileSync(join(dir, 'paystack.ts'), `export const a = '${['sk', 'live', letters].join('_')}'\n`)
  writeFileSync(join(dir, 'database.ts'), `export const b = '${'postgres'}://app:${letters.slice(0, 20)}@db.planted-host.com:5432/app'\n`)
  writeFileSync(join(dir, 'env.ts'), `export const c = { ${'NUXT_BETTER_AUTH_'}SECRET: '${letters.slice(5, 37)}' }\n`)
  writeFileSync(join(dir, 'app/server.ts'), [`db.execute(sql${'.raw'}(name))`, `exec${'Sync'}(\`ls \${name}\`)`, `connect({ host, reject${'Unauthorized'}: false })`, ''].join('\n'))
  writeFileSync(join(dir, 'app/Page.vue'), `<script setup lang="ts">\nconst x = ${'ev'}al(location.hash)\n</script>\n\n<template>\n  <p ${'v-'}html="x" />\n</template>\n`)
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ name: 'planted', version: '1.0.0', lockfileVersion: 3, packages: { '': { name: 'planted', version: '1.0.0', dependencies: { lodash: '4.17.15' } }, 'node_modules/lodash': { version: '4.17.15' } } }))
  const as = (...args) => git(dir, '-c', 'user.name=scan', '-c', 'user.email=scan@localhost', '-c', 'commit.gpgsign=false', ...args)
  as('init', '-q', '-b', 'main')
  as('add', '-A')
  as('commit', '-qm', 'planted')
  // One that only a merge commit adds
  as('checkout', '-q', '-b', 'side')
  as('commit', '-q', '--allow-empty', '-m', 'side')
  as('checkout', '-q', 'main')
  as('merge', '-q', '--no-ff', '--no-commit', 'side')
  writeFileSync(join(dir, 'merged.ts'), `export const d = '${['sk', 'live', [...letters].reverse().join('')].join('_')}'\n`)
  as('add', '-A')
  as('commit', '-qm', 'merged')
}

/** What each scanner must find in the planted repository. Returns, for each, what it missed */
export function missed (scans) {
  const not = (name, places) => places.filter(p => !scans[name].findings.some(f => `${f.path}:${f.line}` === p))
  return {
    secrets: not('secrets', ['paystack.ts:1', 'database.ts:1', 'env.ts:1', 'merged.ts:1']),
    code: not('code', ['app/Page.vue:2', 'app/Page.vue:6', 'app/server.ts:1', 'app/server.ts:2', 'app/server.ts:3']),
    dependencies: scans.dependencies.findings.some(f => f.packages.includes('lodash 4.17.15')) ? [] : ['lodash 4.17.15']
  }
}

function selfTest () {
  const dir = mkdtempSync(join(tmpdir(), 'security-planted-'))
  try {
    plant(dir)
    const { scans } = scan({ repo: dir })
    const out = missed(scans)
    // The secret rules carry their own examples
    try {
      const r = scanner('betterleaks', ['config', 'check', join(HERE, 'security-secrets.toml')])
      if (r.status !== 0) out.secrets.push('an example in security-secrets.toml')
    }
    catch { /* it isn't there to run, which the scan has said */ }
    return Object.fromEntries(Object.keys(SCANS).map(n => [n, scans[n].failed ?? (out[n].length ? `it missed a planted flaw (${out[n].join(', ')})` : null)]))
  }
  finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * The guard's list (D88) names the files that act: where money moves, or a
 * session is made. A finding beside them counts too (#1115), so the app's
 * files are also read by the words in their path. One label too many costs
 * Josh a look; one too few hides a flaw in payments among the chores.
 */
const DOOR_WORDS = {
  'Money moving': ['pay', 'payment', 'payer', 'payee', 'payout', 'payback', 'refund', 'charge', 'settle', 'money', 'gift', 'invoice', 'transfer', 'owed', 'split', 'price', 'pricing', 'credit', 'checkout', 'paystack'],
  'Auth, permissions and RLS': ['auth', 'signin', 'signup', 'password', 'factor', 'session', 'permission', 'role', 'invite', 'invitation', 'bootstrap'],
  'Guests\' words to an AI provider': ['concierge', 'gateway', 'desk']
}
/** The words of a path: api/host/[slug]/write-off, chargeShares.ts and TwoFactorCard.vue each by theirs, plurals as one */
const wordsOf = path => new Set(path.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).map(w => w.replace(/s$/, '')))
const DOOR_PACKAGES = /^(better-auth|@better-auth\/\S+) /

/** The one-way doors a finding is behind (docs/code/35-one-way-doors.md), by the docs guard's own list */
export function doorsOf (f) {
  if (f.scan === 'secrets') return ['Secrets and env']
  if (f.scan === 'dependencies') return f.packages.some(p => DOOR_PACKAGES.test(p)) ? ['Auth, permissions and RLS'] : []
  const words = /^(app|layers|server)\//.test(f.path) ? wordsOf(f.path) : new Set()
  return [...new Set([...doorsOpened([f.path]), ...Object.entries(DOOR_WORDS).filter(([, w]) => w.some(x => words.has(x))).map(([door]) => door)])]
}

const MARK = /<!-- security-scan: ([a-z0-9 -]+) -->/g

/**
 * What is already on an issue with our label (only people who can write to the
 * repository can set a label, so a stranger's issue hides nothing). An issue
 * closed as completed says its findings are gone: one still found is told
 * again. A committed secret stays in the history once it's replaced, so that
 * is told once. A scan that didn't run is never settled by closing its issue.
 */
export function known (issues) {
  const ids = new Set()
  for (const i of issues) {
    if (i.pull_request || !(i.labels ?? []).some(l => (l.name ?? l) === LABEL)) continue
    const stands = i.state === 'open' || i.state_reason === 'not_planned' || i.state_reason === 'duplicate'
    for (const [, list] of String(i.body ?? '').matchAll(MARK)) {
      for (const id of list.split(' ')) if (id.startsWith('x-') ? i.state === 'open' : stands || id.startsWith('s-')) ids.add(id)
    }
  }
  return ids
}

/** Words from a report, safe in an issue: one line, no mark-up, nobody mentioned */
export const plain = s => String(s ?? '').replace(/\s+/g, ' ').replace(/[`<>@[\]|\\*]/g, '').slice(0, 200).trim()

/** A file's path as shown between backticks: [slug] stays, or its link leads nowhere */
const pathOf = s => String(s ?? '').replace(/[\t\r\n`<>@|\\]/g, '').slice(0, 300)

const ORDER = ['critical', 'high', 'unknown', 'moderate', 'low']
const TITLES = { secrets: 'Committed secrets', code: 'Code patterns', dependencies: 'Dependencies' }

/** The week's issue: findings not on an issue yet, or null when there is nothing new */
export function buildIssue ({ report, repo, seen, day, limit = LIMITS.listed }) {
  const scans = Object.keys(SCANS)
  const failed = scans.filter(n => report.scans?.[n]?.failed ?? !report.scans?.[n])
  const stopped = failed.map(n => ({ scan: n, id: `x-${n}` })).filter(f => !seen.has(f.id))
  const all = scans.flatMap(n => report.scans?.[n]?.findings ?? []).filter(f => /^[scd]-[a-f0-9]{16}$/.test(f.id))
  const fresh = all.filter(f => !seen.has(f.id)).sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity) || scans.indexOf(a.scan) - scans.indexOf(b.scan))
  if (!fresh.length && !stopped.length) return null
  const listed = fresh.slice(0, limit)
  const link = (f) => {
    const commit = [f.commit, report.commit].find(c => /^[a-f0-9]{40}$/.test(c ?? ''))
    const text = `\`${pathOf(f.path)}${f.line ? `:${Number(f.line)}` : ''}\``
    return commit ? `[${text}](https://github.com/${repo}/blob/${commit}/${pathOf(f.path).split('/').map(encodeURIComponent).join('/').replace(/[()]/g, c => c === '(' ? '%28' : '%29')}${f.line ? `#L${Number(f.line)}` : ''})` : text
  }
  const line = (f) => {
    const doors = doorsOf(f)
    const what = f.scan === 'dependencies'
      ? `**${plain(f.rule)}** ${plain(f.words)} · ${plain(f.packages.join(', '))}${f.fixed.length ? ` · fixed in ${plain(f.fixed.join(', '))}` : ' · no fix yet'}${f.dev ? ' · development only' : ''}`
      : `**${plain(f.rule)}** ${link(f)}${f.places > 1 ? ` and ${Number(f.places) - 1} more places` : ''}${f.words ? ` · ${plain(f.words)}` : ''}`
    return `- [ ] ${plain(f.severity)} · ${what}${doors.length ? ` · **one-way door:** ${doors.join('; ')}` : ''}`
  }
  const count = `${fresh.length} new finding${fresh.length === 1 ? '' : 's'}`
  const body = [
    `The weekly security scan of ${String(report.commit ?? 'develop').slice(0, 8)} (#1115). Only what isn't on an earlier \`${LABEL}\` issue is listed.`,
    ...stopped.map(f => `\n**The ${f.scan} scan didn't run**, so nothing is known about it this week: ${plain(report.scans?.[f.scan]?.failed ?? 'there is no report')}`),
    ...scans.filter(n => listed.some(f => f.scan === n)).map(n => `\n### ${TITLES[n]}\n${n === 'secrets' ? '\nReplace the secret at its provider first; removing it from the code isn\'t enough. Its value is not shown here.\n' : ''}\n${listed.filter(f => f.scan === n).map(line).join('\n')}`),
    ...(fresh.length > listed.length ? [`\n${fresh.length - listed.length} more are left for next week's issue.`] : []),
    '\nOpen a `bug` for each one worth fixing. Close this as **completed** once all are fixed, or as **not planned** if they are no danger to us: the scan then leaves them out. What each scanner is and how to read it: `docs/code/16-security-baseline.md`, The security scans.',
    `\n<!-- security-scan: ${[...listed, ...stopped].map(f => f.id).join(' ')} -->`
  ].join('\n')
  const door = fresh.some(f => doorsOf(f).length)
  return {
    title: `Security scan, ${day}: ${[fresh.length || !stopped.length ? count : '', stopped.length ? `${stopped.map(f => f.scan).join(' and ')} didn't run` : ''].filter(Boolean).join('; ')}`,
    body,
    labels: ['bug', 'area:platform', LABEL, ...(door ? ['one-way-door'] : [])]
  }
}

function openIssue (file, dry) {
  const repo = process.env.GITHUB_REPOSITORY ?? git('.', 'remote', 'get-url', 'origin').match(/([^/:]+\/[^/]+?)(?:\.git)?\/?$/)[1]
  const api = (path, send) => JSON.parse(must('gh', ['api', `repos/${repo}/${path}`, ...(send ? ['--method', 'POST', '--input', '-'] : [])], { env: process.env, ...(send && { input: JSON.stringify(send), stdio: ['pipe', 'pipe', 'pipe'] }) }))
  const issues = []
  for (let page = 1; ; page++) {
    const more = api(`issues?labels=${LABEL}&state=all&per_page=100&page=${page}`)
    issues.push(...more)
    if (more.length < 100) break
  }
  // No file: the scan job stopped before it could write one, and that is told too
  const report = existsSync(file) ? json(file) : { scans: {} }
  const day = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Accra' })
  const issue = buildIssue({ report, repo, seen: known(issues), day })
  if (!issue) console.log('Nothing new: no issue opened.')
  else if (dry) console.log(`${issue.title}\nLabels: ${issue.labels.join(', ')}\n\n${issue.body}`)
  else {
    // Made first: without its label an issue isn't remembered, and all of it would be told again
    const had = run('gh', ['api', `repos/${repo}/labels/${LABEL}`]).status === 0
    if (!had) api('labels', { name: LABEL, color: '5319e7', description: 'Opened by the weekly security scan (#1115); it remembers these' })
    const made = api('issues', issue)
    console.log(`Opened #${made.number}: ${issue.title}`)
    if (!made.labels.some(l => l.name === LABEL)) throw new Error(`#${made.number} has no ${LABEL} label: add it, or next week tells all of it again`)
  }
  const failed = Object.keys(SCANS).filter(n => report.scans[n]?.failed ?? !report.scans[n])
  if (failed.length) {
    console.log(`::error::The ${failed.join(' and ')} scan didn't run.`)
    process.exitCode = 1
  }
}

const where = f => f.scan === 'dependencies' ? `${f.rule} in ${f.packages.join(', ')}` : `${f.rule} at ${f.path}:${f.line}`

/** The lines scripts/ready.mjs adds to Proof. A secret stops a pull request, and so does not having looked; the other two are for a person to read */
export function readyLines ({ scans }) {
  const { secrets, code, dependencies } = scans
  const few = names => names.length > 5 ? `${names.slice(0, 5).join('; ')}; and ${names.length - 5} more` : names.join('; ')
  const list = s => s.findings.length ? `${s.findings.length} to look at: ${few(s.findings.map(where))}` : 'nothing new'
  return [
    secrets.failed
      ? { ok: false, line: 'secret scan: it didn\'t run', more: [secrets.failed] }
      : { ok: !secrets.findings.length, line: `secret scan of this branch's commits: ${secrets.findings.length ? `${secrets.findings.length} found` : 'none found'}${secrets.unsure?.length ? `, and ${secrets.unsure.length} it can't tell, to look at: ${few(secrets.unsure)}` : ''}`, more: [...secrets.findings.map(f => `${where(f)} in ${f.commit.slice(0, 8)}`), 'A real one: replace it at its provider, now. A made-up one: put betterleaks:allow in a comment on its line. Either way it leaves the commit that added it, not only the next one'] },
    { ok: true, line: `code scan of the changed files: ${code.failed ? `didn't run here (${code.failed})` : `${list(code)}${code.partial ? ` (${code.partial} only partly read)` : ''}`}` },
    { ok: true, line: `dependency scan: ${dependencies.failed ? `didn't run here, the weekly scan covers it (${dependencies.failed})` : dependencies.skipped ? `not needed, ${dependencies.skipped}` : list(dependencies)}` }
  ]
}

function main (args) {
  const value = name => args.includes(name) ? args[args.indexOf(name) + 1] : null
  if (args.includes('--issue')) return openIssue(value('--issue'), args.includes('--dry-run'))

  const out = value('--out')
  const checks = out || args.includes('--self-test') ? selfTest() : {}
  for (const [name, wrong] of Object.entries(checks)) console.log(`${wrong ? 'FAIL' : 'ok  '} self-test, ${name}: ${wrong ?? 'found what was planted'}`)
  if (args.includes('--self-test')) {
    process.exitCode = Object.values(checks).some(Boolean) ? 1 : 0
    return
  }

  const report = scan({ since: value('--since') })
  for (const [name, s] of Object.entries(report.scans)) {
    // A scanner that misses a planted flaw says nothing by finding none
    if (checks[name]) s.failed ??= checks[name]
    console.log(`${name}: ${s.failed ? `didn't run: ${s.failed}` : s.skipped ? `not needed, ${s.skipped}` : `${s.findings.length} found${s.lower ? `, and ${s.lower} left out as unsure or not ours` : ''}${s.partial ? `; ${s.partial} files only partly read` : ''}`}`)
    if (!out) for (const f of s.findings) console.log(`  ${f.severity} · ${where(f)}`)
  }
  if (out) writeFileSync(out, JSON.stringify(report, null, 1))
  else if (Object.values(report.scans).some(s => s.failed || s.findings.length)) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2))
