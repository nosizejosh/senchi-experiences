/** Whether a staff desk may work, and that the gate on its tests is wired in (#1094, #1200) */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AI_DESK_DEFAULTS } from '../../layers/concierge/shared/utils/aiDeskRules'
import { noAnswerReason, staffState } from '../../layers/concierge/server/lib/deskState'

const on = { ...AI_DESK_DEFAULTS, switch: 'on' as const, capCedis: 200, alertPercent: 80 }
const ready = { keySet: true, tested: true }

describe('a staff desk works only when all of it is so', () => {
  it.each([
    ['switched off', { ...on, switch: 'off' as const }, ready, 0, 'switched_off'],
    ['no key', on, { keySet: false, tested: true }, 0, 'no_key'],
    ['its tests haven\'t passed with this model', on, { keySet: true, tested: false }, 0, 'not_tested'],
    ['at its cap', on, ready, 20_000, 'over_cap'],
    ['all well', on, ready, 19_999, null]
  ])('%s', (_, rules, r, spent, why) => {
    expect(staffState(rules, r, spent)).toMatchObject({ on: !why, why })
  })
})

describe('the gate on its tests is asked (#1200)', () => {
  // A stand-in model needs no tests, so a server check can't see this gate go
  const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\s\/\/[^\n]*/g, '')
  it('by the route that switches a desk on, before it saves', () => {
    const route = code('server/api/admin/rules/[group].put.ts')
    expect(route).toMatch(/const refused = [^\n]*deskSwitchProblem\(g\.key, b\.data\.settings\)/)
    expect(route.indexOf('if (refused) throw')).toBeGreaterThan(0)
    expect(route.indexOf('if (refused) throw')).toBeLessThan(route.indexOf('saveRules('))
  })
  it('by the gateway, on every call, and any reason it gives stops the call before the model', () => {
    const gateway = code('layers/concierge/server/utils/aiGateway.ts')
    expect(gateway).toMatch(/const problem: DeskProblem \| null = deskProblem\(ask\) \?\? await deskState\(desk\)\.then\(s => \(s\.why \? \{ why: s\.why \} : null\)\)\s+if \(problem\) \{/)
    expect(gateway.indexOf('return { refused: problem.why')).toBeLessThan(gateway.indexOf('runDeskWork(ask,'))
    // And so do photos beyond the desk's settings, by the same limits the model's call is given (#1264)
    expect(gateway).toMatch(/const photo = photoProblem\(ask, photos\)\s+if \(photo\) \{[^}]*\}\)\s+return \{ refused: photo\.why/)
    expect(gateway.indexOf('return { refused: photo.why')).toBeLessThan(gateway.indexOf('runDeskWork(ask,'))
    expect(gateway).toMatch(/staffState\(rules, \{ keySet: env\.keySet, tested: deskTested\(desk, env\) \}/)
  })
})

describe('why there was no answer', () => {
  const said = (role: string) => [{ role: 'user' }, { role }]
  it('ran out of calls, still asking for tools; or the model said nothing, or failed', () => {
    expect(noAnswerReason({ calls: 6, messages: said('tool') }, 6)).toBe('too_many')
    expect(noAnswerReason({ calls: 1, messages: said('assistant') }, 1)).toBe('failed')
    expect(noAnswerReason({ calls: 2, messages: said('assistant') }, 6)).toBe('failed')
    expect(noAnswerReason(null, 6)).toBe('failed')
    expect(noAnswerReason({ calls: 1, messages: said('assistant'), stopped: 'cut_off' }, 6)).toBe('cut_off')
    expect(noAnswerReason({ calls: 1, messages: said('assistant'), stopped: 'declined' }, 6)).toBe('declined')
  })
})
