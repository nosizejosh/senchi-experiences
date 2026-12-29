/**
 * The model test's "models" box is typed by whoever runs the workflow, in a
 * step that holds the three AI providers' keys (#1171). What is typed is never
 * part of a command: it goes in by the environment, only models on the list are
 * run, and the test is started with its arguments as a list (execFile).
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const root = resolve(__dirname, '../../..')
const workflows = join(root, '.github/workflows')
// Named apart, so the checks above it still run where the module is missing
const LIST = '../../../scripts/lib/concierge-models.mjs'
interface Step { name?: string, run?: string, env?: Record<string, string> }
const steps = readdirSync(workflows).filter(f => /\.ya?ml$/.test(f)).flatMap(f =>
  Object.values(parse(readFileSync(join(workflows, f), 'utf8')).jobs as Record<string, { steps?: Step[] }>)
    .flatMap(job => (job.steps ?? []).map(step => ({ file: f, ...step }))))

const HOSTILE = (mark: string) => `x"; touch '${mark}'; echo "`
/** The command with each ${{ … }} filled in as GitHub does it: pasted in, before the shell reads it */
const asGitHubRuns = (run: string, typed: string) => run.replace(/\$\{\{\s*inputs\.models\s*\}\}/g, () => typed)

describe('what someone types never becomes part of a command', () => {
  it('no workflow pastes a typed or outside value into a command (Semgrep\'s run-shell-injection)', () => {
    const pasted = /\$\{\{[^}]*\b(inputs\.|github\.event\.|github\.head_ref)[^}]*\}\}/
    expect(steps.filter(s => pasted.test(s.run ?? '')).map(s => `${s.file}: ${s.name ?? s.run}`), 'pass it in by env:').toEqual([])
  })

  it('the workflow gives the launcher what was typed, by env:, and nothing is pasted into its command', () => {
    const step = steps.find(s => s.file === 'concierge-model-test.yml' && s.name === 'Run the 30 conversations on each model')!
    expect(step.env?.MODELS).toBe('${{ inputs.models }}')
    expect(step.run).toContain('node scripts/concierge-model-run.mjs ')
    // Any ${{ }} at all: env.MODELS in the line would paste the typed text back in
    expect(step.run).not.toContain('${{')
  })

  // Needs bash, which the runners have and a Windows laptop may not
  it.skipIf(process.platform === 'win32')('a command typed into "models" doesn\'t run', () => {
    const step = steps.find(s => s.file === 'concierge-model-test.yml' && s.name === 'Run the 30 conversations on each model')!
    const dir = mkdtempSync(join(tmpdir(), 'models-'))
    try {
      // A stand-in for node: only the shell's own reading of the line is tried
      writeFileSync(join(dir, 'node'), '#!/bin/sh\nexit 0\n')
      chmodSync(join(dir, 'node'), 0o755)
      const mark = join(dir, 'ran')
      spawnSync('bash', ['-e', '-c', asGitHubRuns(step.run!, HOSTILE(mark))], { env: { PATH: `${dir}${delimiter}${process.env.PATH}`, MODELS: HOSTILE(mark) } })
      expect(existsSync(mark)).toBe(false)
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('only models on the list are run', () => {
  const run = (script: string, args: string[], models?: string) => spawnSync(process.execPath, ['--experimental-strip-types', script, ...args], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, ...(models === undefined ? {} : { MODELS: models }) } })

  it('the list: the three of D237 and Sonnet, each with its rates; blank means the three', async () => {
    const { DEFAULT_MODELS, MODEL_RATES, parseModels } = await import(/* @vite-ignore */ LIST)
    expect(parseModels('')).toEqual(DEFAULT_MODELS)
    expect(parseModels(' openai:gpt-6-luna , openai:gpt-6-luna ')).toEqual(['openai:gpt-6-luna'])
    for (const m of DEFAULT_MODELS) expect(MODEL_RATES[m], m).toHaveLength(3)
    const workflow = parse(readFileSync(join(workflows, 'concierge-model-test.yml'), 'utf8'))
    expect(parseModels(workflow.on.workflow_dispatch.inputs.models.default)).toEqual(DEFAULT_MODELS)
    for (const bad of ['anthropic:unheard-of', 'standin:honest', 'constructor', '$(id)', 'openai:gpt-6-luna;id', '--out']) expect(() => parseModels(bad), bad).toThrow('Not on the list')
  })

  it('the launcher and the test itself both refuse anything else, before a key is used', () => {
    for (const r of [run('scripts/concierge-model-run.mjs', ['--site', 'http://localhost:9'], '$(id)'), run('scripts/concierge-model-test.mjs', ['--site', 'http://localhost:9', '--models', '$(id)'])]) {
      expect(r.stderr).toContain('Not on the list')
      expect(r.status).toBe(2)
    }
  })

  it('the launcher hands the test its arguments as a list, and takes the models from MODELS alone', async () => {
    const { modelTestArgs } = await import(/* @vite-ignore */ LIST)
    expect(modelTestArgs('anthropic:claude-haiku-5-5,openai:gpt-6-luna', ['--site', 'http://localhost:3000']))
      .toEqual(['--experimental-strip-types', 'scripts/concierge-model-test.mjs', '--site', 'http://localhost:3000', '--models', 'anthropic:claude-haiku-5-5,openai:gpt-6-luna'])
    // One on the line would be overridden without a word, and the run would pay for models nobody chose
    expect(() => modelTestArgs('', ['--models', 'anthropic:claude-sonnet-5-5'])).toThrow('MODELS')
    // It does reach the test, which then asks for what is missing, and its exit code comes back
    const r = run('scripts/concierge-model-run.mjs', [], 'openai:gpt-6-luna')
    expect(r.stderr).toContain('Give --site')
    expect(r.status).toBe(2)
  })
})
