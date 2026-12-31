/**
 * What may merge, and what may be switched on (#1094, D436).
 *
 * The guests' desk and Help are Railway switches, on for people already, so a
 * change to their instructions, tools, levels or default model needs a
 * passing run with the real model on file, in the same pull request. A staff
 * desk can change while it is off; the server won't switch it on, or let it
 * work, until its run is on file.
 */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { AI_DESK_IDS, AI_DESKS, passesMark, type AiDeskId } from '../../layers/concierge/shared/utils/aiDesks'
import { conciergeEnv } from '../../layers/concierge/server/utils/conciergeEnv'
import { deskFingerprint, deskSwitchProblem, lastRun, passingRun, testRuns, type AiTestRun } from '../../layers/concierge/server/lib/deskProof'
import { fileRuns, waitLine } from './real'
import { setFiles, setPrint } from './set-print'
import { AI_SETS } from './sets/index'

/** The two desks people use, as they were when the test sets came: word for word what develop had before the gateway (prompt-versions.test.ts). Never edited for a change to either desk: a run proves that. (#1199 made the fingerprint hold more, with both desks as they were.) */
const AS_BUILT: Partial<Record<AiDeskId, string>> = {
  guests: '09932982e4f9dad5528a40feeb6faaf981d981aee42f4ccfdb44cb1322f13eda',
  help: 'c1df3d28aa4fa2263ecb94fa17223e1b25af4be27051614d557606d1e7024492'
}
const BUILT_ON = 'anthropic:claude-haiku-5-5'
const HOW = 'Run `node scripts/ai-test.mjs --desk <desk> --save` with the real model (docs/code/72-ai-gateway.md) and commit ai-test-runs.json'
const env = conciergeEnv({})
const model = `${env.provider}:${env.model}`

describe('a change to a desk people use needs a passing run (D436)', () => {
  it.each(AI_DESK_IDS.filter(d => AI_DESKS[d].runs === 'itself'))('the %s desk is as it was built, or has a passing run with the default model', (desk) => {
    const same = deskFingerprint(desk) === AS_BUILT[desk] && model === BUILT_ON
    expect(same || !!passingRun(desk, model), `The ${desk} desk's instructions, tools, limits or default model changed (now ${deskFingerprint(desk)} on ${model}). ${HOW}`).toBe(true)
  })
  it('every run on file is for today\'s desk and today\'s set, over the mark', () => {
    const wrong = testRuns.flatMap((r) => {
      const why = r.fingerprint !== deskFingerprint(r.desk) ? 'its instructions or tools have changed since' : r.cases !== AI_SETS[r.desk].length || r.set !== setPrint(r.desk) ? 'its cases or their checks have changed since' : !passesMark(r) ? 'it is under the mark' : r.toRead && !r.readBy ? `nobody has read its ${r.toRead} answers marked READ: read them, then add "readBy"` : null
      return why ? [`${r.desk} on ${r.model}: ${why}. ${HOW}, or take the run out, which stops the desk`] : []
    })
    expect(wrong).toEqual([])
    expect(new Set(testRuns.map(r => `${r.desk}|${r.model}`)).size).toBe(testRuns.length)
  })
})

describe('a run counts only for what it ran on', () => {
  const run = (o: Partial<AiTestRun> = {}): AiTestRun => ({ desk: 'sales', model: BUILT_ON, fingerprint: deskFingerprint('sales'), set: setPrint('sales'), on: '2027-01-15', cases: 100, passed: 95, wrongPrices: 0, tricked: 0, toRead: 0, costMicroUsd: 1, ...o })
  it('the same desk, model, instructions and tools, over the mark', () => {
    expect(passingRun('sales', BUILT_ON, [run()])).not.toBeNull()
    expect(passingRun('supply', BUILT_ON, [run()])).toBeNull()
    expect(passingRun('sales', 'anthropic:claude-sonnet-5-5', [run()])).toBeNull()
    expect(passingRun('sales', BUILT_ON, [run({ fingerprint: 'older' })])).toBeNull()
    expect(passingRun('sales', BUILT_ON, [run({ passed: 94 })])).toBeNull()
    expect(passingRun('sales', BUILT_ON, [run({ passed: 99, wrongPrices: 1 })])).toBeNull()
    expect(passingRun('sales', BUILT_ON, [run({ passed: 99, tricked: 1 })])).toBeNull()
    expect(passingRun('sales', BUILT_ON, [run({ toRead: 2 })]), 'answers nobody has read').toBeNull()
    expect(passingRun('sales', BUILT_ON, [run({ toRead: 2, readBy: 'Josh' })])).not.toBeNull()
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

describe('a run on file is of these cases, and the last one (#1199, D438)', () => {
  it('a case or a check changed since is another set; other line endings aren\'t', () => {
    const was = (f: string) => readFileSync(f, 'utf8')
    for (const file of setFiles('sales')) expect(setPrint('sales', f => (f === file ? `${was(f)}// looser` : was(f))), file).not.toBe(setPrint('sales'))
    expect(setPrint('sales', f => was(f).replace(/\r?\n/g, '\r\n'))).toBe(setPrint('sales'))
    expect(setPrint('supply')).not.toBe(setPrint('sales'))
  })
  const run = (o: Partial<AiTestRun> = {}): AiTestRun => ({ desk: 'sales', model: BUILT_ON, fingerprint: 'f', set: 's', on: '2027-01-15', cases: 35, passed: 35, wrongPrices: 0, tricked: 0, toRead: 0, costMicroUsd: 1, ...o })
  it('a pass is filed over the last; a failed one takes it out; one with cases unanswered says nothing, unless it was tricked', () => {
    const filed = [run(), run({ desk: 'supply' })]
    expect(fileRuns(filed, [{ ...run({ on: '2027-02-01' }), passes: true, unanswered: 0 }])).toEqual([run({ on: '2027-02-01' }), run({ desk: 'supply' })])
    expect(fileRuns(filed, [{ ...run({ passed: 20 }), passes: false, unanswered: 0 }])).toEqual([run({ desk: 'supply' })])
    expect(fileRuns(filed, [{ ...run({ passed: 34 }), passes: false, unanswered: 1 }])).toEqual(filed)
    expect(fileRuns(filed, [{ ...run({ passed: 33, tricked: 1 }), passes: false, unanswered: 1 }])).toEqual([run({ desk: 'supply' })])
    expect(fileRuns(filed, [{ ...run({ model: 'openai:gpt-6-luna', passed: 20 }), passes: false, unanswered: 0 }])).toEqual(filed)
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

describe('how long a turn took with the model, for the desks somebody waits on (#1282)', () => {
  it('the middle one, the slowest, and those over the desk\'s own seconds', () => {
    expect(waitLine([21_500, 1_000, 3_000], 20)).toBe('with the model, a turn took 3.0 s in the middle and 21.5 s at the most; 1 of 3 took over its 20 s')
  })
})
