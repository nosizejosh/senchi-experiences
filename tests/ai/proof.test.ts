/**
 * What may merge, and what may be switched on (#1094, D436).
 *
 * The guests' desk and Help are Railway switches, on for people already, so a
 * change to their instructions, tools, levels or default model needs a
 * passing run with the real model on file, in the same pull request. A staff
 * desk can change while it is off; the server won't switch it on, or let it
 * work, until its run is on file.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { AI_DESK_IDS, AI_DESKS, passesMark, type AiDeskId } from '../../layers/concierge/shared/utils/aiDesks'
import { conciergeEnv } from '../../layers/concierge/server/utils/conciergeEnv'
import { deskFingerprint, deskSwitchProblem, lastRun, passingRun, testRuns, type AiTestRun } from '../../layers/concierge/server/lib/deskProof'
import { AI_SETS } from './sets/index'

/** The two desks people use, as they were when the test sets came: word for word what develop had before the gateway (prompt-versions.test.ts). Never edited: a change to either desk is proved by a run, not here */
const AS_BUILT: Partial<Record<AiDeskId, string>> = {
  guests: '4e1b9d4e3a47873ace51cb47c081dff86939efed6ec10ed0fd43a8184091ce99',
  help: '14cf359b885e4aceb6a3bca9cdc8d3636622ba62964459454db3a4b786951b2d'
}
const BUILT_ON = 'anthropic:claude-haiku-5-5'
const HOW = 'Run `node scripts/ai-test.mjs --desk <desk> --save` with the real model (docs/code/72-ai-gateway.md) and commit ai-test-runs.json'
const env = conciergeEnv({})
const model = `${env.provider}:${env.model}`

describe('a change to a desk people use needs a passing run (D436)', () => {
  it.each(AI_DESK_IDS.filter(d => AI_DESKS[d].runs === 'itself'))('the %s desk is as it was built, or has a passing run with the default model', (desk) => {
    const same = deskFingerprint(desk) === AS_BUILT[desk] && model === BUILT_ON
    expect(same || !!passingRun(desk, model), `The ${desk} desk's instructions, tools or default model changed (now ${deskFingerprint(desk)} on ${model}). ${HOW}`).toBe(true)
  })
  it('every run on file is for today\'s desk and today\'s set, over the mark', () => {
    const wrong = testRuns.flatMap((r) => {
      const why = r.fingerprint !== deskFingerprint(r.desk) ? 'its instructions or tools have changed since' : r.cases !== AI_SETS[r.desk].length ? 'its set has other cases now' : !passesMark(r) ? 'it is under the mark' : null
      return why ? [`${r.desk} on ${r.model}: ${why}. ${HOW}, or take the run out, which stops the desk`] : []
    })
    expect(wrong).toEqual([])
    expect(new Set(testRuns.map(r => `${r.desk}|${r.model}`)).size).toBe(testRuns.length)
  })
})

describe('a run counts only for what it ran on', () => {
  const run = (o: Partial<AiTestRun> = {}): AiTestRun => ({ desk: 'sales', model: BUILT_ON, fingerprint: deskFingerprint('sales'), on: '2027-01-15', cases: 100, passed: 95, wrongPrices: 0, tricked: 0, costMicroUsd: 1, ...o })
  it('the same desk, model, instructions and tools, over the mark', () => {
    expect(passingRun('sales', BUILT_ON, [run()])).not.toBeNull()
    expect(passingRun('supply', BUILT_ON, [run()])).toBeNull()
    expect(passingRun('sales', 'anthropic:claude-sonnet-5-5', [run()])).toBeNull()
    expect(passingRun('sales', BUILT_ON, [run({ fingerprint: 'older' })])).toBeNull()
    expect(passingRun('sales', BUILT_ON, [run({ passed: 94 })])).toBeNull()
    expect(passingRun('sales', BUILT_ON, [run({ passed: 99, wrongPrices: 1 })])).toBeNull()
    expect(passingRun('sales', BUILT_ON, [run({ passed: 99, tricked: 1 })])).toBeNull()
    expect(lastRun('sales', BUILT_ON, [run({ passed: 94 })])?.passed).toBe(94)
  })
  it('a tool given another level is another desk', () => {
    const was = deskFingerprint('sales')
    AI_DESKS.sales.tools.open_task = 2
    try { expect(deskFingerprint('sales')).not.toBe(was) }
    finally { AI_DESKS.sales.tools.open_task = 1 }
    expect(deskFingerprint('sales')).toBe(was)
  })
})

describe('a staff desk is switched on only once its tests have passed with the model in use', () => {
  const on = { switch: 'on' }
  afterEach(() => {
    for (const k of ['NUXT_CONCIERGE_MODEL', 'NUXT_CONCIERGE_API_BASE', 'NUXT_SITE_ENV']) Reflect.deleteProperty(process.env, k)
  })
  it('refused without a run on file; off, and every other group of settings, are left alone', () => {
    process.env.NUXT_CONCIERGE_MODEL = 'a-model-never-tested'
    expect(deskSwitchProblem('ai-desk-sales', on)).toMatch(/^The Sales desk can't be switched on\. Its tests haven't passed with this AI model yet\./)
    expect(deskSwitchProblem('ai-desk-sales', { switch: 'off' })).toBeNull()
    expect(deskSwitchProblem('bookings', on)).toBeNull()
    expect(deskSwitchProblem('concierge_limits', on)).toBeNull()
  })
  it('a stand-in model needs none, and there is no stand-in in production', () => {
    process.env.NUXT_CONCIERGE_MODEL = 'a-model-never-tested'
    process.env.NUXT_CONCIERGE_API_BASE = 'http://localhost:4013'
    expect(deskSwitchProblem('ai-desk-sales', on)).toBeNull()
    process.env.NUXT_SITE_ENV = 'production'
    expect(deskSwitchProblem('ai-desk-sales', on)).not.toBeNull()
  })
})
