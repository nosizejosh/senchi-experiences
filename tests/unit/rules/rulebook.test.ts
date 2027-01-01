import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkRules, rulesFrom } from '../../../layers/shared/shared/utils/ruleSettings'
import {
  businessRule, checkedWords, levelProblem, limitsToUse, ownerGroupFor, PLATFORM_OWNER, RAISING_GROUP, readRule, RULEBOOK, RULEBOOK_STATES, rulebookState, ruleGroupFor, ruleIdsIn, ruleLimitWords, ruleProblems, type BusinessRule
} from '../../../layers/rules/shared/utils/rulebook'
import { activitySubject } from '../../../layers/activity/shared/utils/activity'
import { ORGANISER_RULES } from '../../../layers/organisers/shared/utils/organiserRules'

/**
 * The rulebook (#1086, D430). The seed is typed out below from the issues
 * (#1086, #1125, #1126, #1270), not read back from the registry, so a limit changed
 * by accident fails here.
 */
const root = join(__dirname, '../../..')
const rule = (id: string) => businessRule(id)!
const targets = (r: BusinessRule) => r.level === 'block' ? 'block' : r.level.map(b => b.target)

const SEED: Record<string, { limits: Record<string, number | string>, checked: string, level: 'block' | number[] }> = {
  R1: { limits: { minPercent: 20, floorPercent: 18 }, checked: 'daily', level: [1, 3] },
  R2: { limits: { max2028Percent: 70, max2029Percent: 55 }, checked: 'monthly', level: [1] },
  R3: { limits: { months: 2, spendPercent: 10, pauseMonths: 1 }, checked: 'weekly', level: [1, 2] },
  R4: { limits: { thresholdCedis: 750000, firstPercent: 60, secondPercent: 80 }, checked: 'weekly', level: [1] },
  R5: { limits: { maxBp: 150, partnerPercent: 5 }, checked: 'daily', level: [2] },
  R6: { limits: { days: 14 }, checked: 'daily', level: [2] },
  R7: { limits: { maxPercent: 20 }, checked: 'monthly', level: [1] },
  R8: { limits: { maxPercent: 25, days: 7, dayOutCedis: 155, weekendCedis: 200, groupTripCedis: 304, companyDayCedis: 848, huntCedis: 575 }, checked: 'daily', level: [2] },
  R9: { limits: { ratings: 5 }, checked: 'event', level: 'block' },
  R10: { limits: { budgetCedis: 0 }, checked: 'event', level: 'block' },
  R11: { limits: { guestsPercent: 25, companiesPercent: 50 }, checked: 'monthly', level: [1, 3] },
  R12: { limits: { per10Trips: 3 }, checked: 'monthly', level: [1] },
  R13: { limits: { days: 7 }, checked: 'daily', level: [3] },
  R14: { limits: { alertHours: 20 }, checked: 'hourly', level: [1] },
  R15: { limits: { times: 3, companyDays: 0 }, checked: 'weekly', level: [2, 3] },
  R16: { limits: { maxPercent: 40 }, checked: 'weekly', level: [2] },
  R17: { limits: {}, checked: 'live', level: 'block' },
  R18: { limits: { acceptedPercent: 90 }, checked: 'daily', level: [2] },
  R19: { limits: { last: 10, minTenths: 45, pauseTenths: 40, triageHours: 24 }, checked: 'event', level: [3, 2] },
  R20: { limits: { days: 7 }, checked: 'weekly', level: [1] },
  R21: { limits: { perMonth: 2 }, checked: 'monthly', level: [1] },
  R22: { limits: { maxCedis: 400, firstTimePercent: 90 }, checked: 'monthly', level: [1] },
  R23: { limits: { located: 3, bookable: 1 }, checked: 'weekly', level: [2] },
  R24: { limits: { days: 7 }, checked: 'daily', level: [2] },
  R25: { limits: { maxPercent: 15, rewardCapCedis: 0 }, checked: 'event', level: [2] },
  R26: { limits: { by: 1080, pageAt: 1200 }, checked: 'daily', level: [2] },
  R27: { limits: { by: 480, checkAt: 450, eveAt: 1080, eveCallAt: 1200 }, checked: 'daily', level: [2] },
  R28: { limits: { minutes: 15 }, checked: 'live', level: [2, 3] },
  R29: { limits: { replyHours: 48 }, checked: 'daily', level: [2, 3] },
  R30: { limits: { g1Bookings: 40, g1CompanyDays: 4, g1Ratings: 20, g1KeptPercent: 20, g2Months: 3, g2Partners: 25, g2Companies: 12, g3SalesCedis: 400000, g3DaysWithoutOwner: 30 }, checked: 'weekly', level: [0] },
  R31: { limits: { firstDay: '2027-09-30', firstBookings: 40, firstCompanyDays: 4, secondDay: '2028-06-30', keptPercent: 18, reserveMonths: 1 }, checked: 'weekly', level: [1] },
  R32: { limits: {}, checked: 'live', level: [2] },
  R33: { limits: {}, checked: 'event', level: 'block' },
  R34: { limits: {}, checked: 'live', level: 'block' },
  R35: { limits: {}, checked: 'event', level: 'block' },
  R36: { limits: { outsidePercent: 30, directPercent: 60 }, checked: 'weekly', level: [1] },
  R37: { limits: { containHours: 24, causeDays: 7, closeDays: 30, checkDays: 60, overdue: 5 }, checked: 'daily', level: [1] },
  R38: { limits: { reviewDays: 35, lapseDays: 30 }, checked: 'daily', level: [1] },
  R39: { limits: { lookups: 10000, address: 500 }, checked: 'live', level: [1] }
}

/** The plan's names for the measures, R1 to R39; R29 has two */
const MEASURES = 'kept_share_30d fixed_cost_share_quarter cash_reserve vat_turnover_12m refund_share_60d company_overdue company_concentration_12m cost_to_win ads_need_ratings codes_budget repeat_rate_12m group_loop_6m lead_next_step_age quote_turnaround quote_coverage partner_concentration_90d product_on_sale partner_answers stop_rating_last10 partner_paid_days bookings_per_partner cost_per_tested_experience atlas_coverage tip_verdict_days tip_bad_share stops_confirmed_by driver_details_by incident_first_response review_reply gates stop_rules ai_spend ai_tests agent_actions personal_data channel_dependency capa_clocks risk_review place_lookups'.split(' ')

describe('the registry (#1086, D430)', () => {
  it('holds R1 to R39, each once, with a measure of its own', () => {
    expect(RULEBOOK.map(r => r.id).sort()).toEqual(Array.from({ length: 39 }, (_, i) => `R${i + 1}`).sort())
    expect(MEASURES.map((_, i) => rule(`R${i + 1}`).measure)).toEqual(MEASURES)
    expect(RULEBOOK.filter(r => r.also).map(r => `${r.id} ${r.also}`)).toEqual(['R29 review_asked'])
    expect(RULEBOOK.filter(r => r.forPlaybooks).map(r => `${r.id} ${r.forPlaybooks}`)).toEqual(['R11 come_backs_due', 'R27 ride_cars_by'])
  })
  it.each(Object.keys(SEED))('%s is as the plan seeded it', (id) => {
    const r = rule(id)
    expect({ limits: r.defaults, checked: r.checked, level: targets(r) }).toEqual(SEED[id])
  })
  it('every rule has an owner, a level, a measure and a response', () => {
    expect(RULEBOOK.flatMap(ruleProblems)).toEqual([])
  })
  it('names a rule that lacks one of them', () => {
    const whole = rule('R5')
    expect(ruleProblems({ ...whole, owner: '' as never })).toEqual(['R5: no owner'])
    expect(ruleProblems({ ...whole, level: [] })).toEqual(['R5: no level'])
    expect(ruleProblems({ ...whole, level: undefined as never })).toEqual(['R5: no level'])
    expect(ruleProblems({ ...whole, measure: '' })).toEqual(['R5: no measure'])
    expect(ruleProblems({ ...whole, measures: ' ' })).toEqual(['R5: no measure'])
    expect(ruleProblems({ ...whole, response: '' })).toEqual(['R5: no response'])
  })
  it('starts every rule at level 1 and only the gates at 0 (Josh, 27 Dec 2026)', () => {
    const starts = RULEBOOK.flatMap(r => r.level === 'block' ? [] : r.level.map(b => `${r.id} ${b.start}`))
    expect(starts.filter(s => !s.endsWith(' 1'))).toEqual(['R30 0'])
    expect(RULEBOOK.every(r => r.owner === PLATFORM_OWNER)).toBe(true)
  })
  it('the defaults are inside their own bounds, and each group has its own fields', () => {
    for (const r of RULEBOOK) {
      const g = ruleGroupFor(r)
      expect(checkRules(g, g.defaults), r.id).toEqual({ settings: g.defaults })
      expect(new Set(g.fields.map(f => f.key)).size, r.id).toBe(g.fields.length)
      expect(Object.keys(g.defaults).sort(), r.id).toEqual(g.fields.map(f => f.key).sort())
    }
  })
  it('the code it says is built is there', () => {
    const named = RULEBOOK.flatMap(r => (r.built ?? []).map(b => b.code))
    expect(named.length).toBeGreaterThan(5)
    expect(named.filter(f => !existsSync(join(root, f)))).toEqual([])
  })
})

describe('a rule id named in code is in the registry', () => {
  const BOOK = 'layers/rules/shared/utils/rulebook.ts'
  const walk = (d: string): string[] => existsSync(d) ? readdirSync(d).flatMap(n => statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]) : []
  // Pages, components, server and shared code, and the scripts: everything that runs, but the registry itself
  const files = ['app', 'layers', 'server', 'scripts'].flatMap(d => walk(join(root, d))).filter(f => /\.(ts|vue|mjs)$/.test(f)).map(f => relative(root, f).replace(/\\/g, '/')).filter(f => f !== BOOK)
  const named = files.flatMap(f => ruleIdsIn(readFileSync(join(root, f), 'utf8')).map(id => ({ f, id })))
  it('reads an id however it is written', () => {
    expect(ruleIdsIn("await ruleLimits('R5'); // rules R12 and R98 say so\nconst k = { R7: 1 }\n$fetch('/api/admin/rulebook/R99'); get('rules.r41-owner'); (R40, #1088)").sort()).toEqual(['R12', 'R40', 'R41', 'R5', 'R7', 'R98', 'R99'])
    expect(ruleIdsIn('<RuleSheet id="R77" />')).toEqual(['R77'])
    expect(ruleIdsIn('D430, AR10, "R2D2", ERR5, PR12, rules.reminders, R0')).toEqual([])
  })
  it('looks at pages, server code and scripts', () => {
    for (const f of ['layers/rules/app/pages/admin/[tenant_slug]/system/rules.vue', 'layers/rules/server/utils/rulebook.ts', 'scripts/rulebook-check.mjs']) expect(files).toContain(f)
    expect(named.some(n => n.f.endsWith('.vue') || n.f.startsWith('scripts/'))).toBe(true)
  })
  it('and names none that isn\'t registered', () => {
    expect(named.filter(n => !businessRule(n.id)).map(n => `${n.f}: ${n.id} is not in the rulebook (${BOOK})`)).toEqual([])
  })
})

describe('a rule as a setting (D267)', () => {
  const save = (id: string, change: Record<string, unknown>) => {
    const g = ruleGroupFor(rule(id))
    return checkRules(g, { ...g.defaults, ...change })
  }
  it('refuses what is out of bounds, or doesn\'t fit together', () => {
    expect(save('R1', { minPercent: 61 })).toEqual({ error: 'Keep at least: a whole number from 5% to 60%.' })
    expect(save('R1', { minPercent: 15 })).toEqual({ error: 'The floor can\'t be above the least to keep.' })
    expect(save('R26', { pageAt: 1080 })).toEqual({ error: 'The call comes after the time to confirm by.' })
    expect(save('R31', { secondDay: '2027-09-30' })).toEqual({ error: 'The second stop date comes after the first.' })
    expect(save('R5', { level: 4 })).toHaveProperty('error')
    expect(save('R5', { level: String(3) })).toHaveProperty('error')
  })
  it('keeps to its own key, one the event log keeps too', () => {
    for (const r of RULEBOOK) expect(activitySubject('platform_setting', `rules.${ruleGroupFor(r).key}`).id, r.id).toBe(`rules.${r.id.toLowerCase()}`)
    expect([ruleGroupFor(rule('R5')).key, ownerGroupFor(rule('R5'), [], 'Josh').key]).toEqual(['r5', 'r5-owner'])
    expect([RAISING_GROUP.key, ORGANISER_RULES.key]).toEqual(['rulebook', 'organisers'])
  })
  it('an owner who has left gives the rule back to the platform\'s owner, and leaves its limits alone', () => {
    const with2 = ownerGroupFor(rule('R5'), [{ id: 'a', name: 'Ama' }], 'Josh')
    const without = ownerGroupFor(rule('R5'), [], 'Josh')
    expect(rulesFrom(with2, { owner: 'a' })).toEqual({ owner: 'a' })
    expect(rulesFrom(without, { owner: 'a' })).toEqual({ owner: PLATFORM_OWNER })
    expect(ruleGroupFor(rule('R5')).fields.map(f => f.key)).toEqual(['maxBp', 'partnerPercent', 'level'])
  })
  it('a value that no longer fits stays, and takes nothing else with it', () => {
    // Saved when the bound was higher, with a level somebody turned down
    const stored = { maxPercent: 30, days: 7, companyDayCedis: 50_000, level: 0 }
    expect(readRule(rule('R8'), stored)).toMatchObject({ maxPercent: 30, companyDayCedis: 50_000, level: 0, huntCedis: 575 })
    expect(readRule(rule('R8'), { ...stored, maxPercent: 'x' })).toMatchObject({ maxPercent: 25, level: 0 })
    expect(readRule(rule('R8'), undefined)).toEqual(ruleGroupFor(rule('R8')).defaults)
  })
  it('gives code null for a limit nobody has chosen, never 0', () => {
    expect(limitsToUse(rule('R10'), undefined)).toEqual({ budgetCedis: null })
    expect(limitsToUse(rule('R10'), { budgetCedis: 500 })).toEqual({ budgetCedis: 500 })
    // A 0 that means none is a 0
    expect(limitsToUse(rule('R37'), { overdue: 0 }).overdue).toBe(0)
  })
  it('level 2 waits for enough responses accepted unchanged; 3, 0 and going down don\'t', () => {
    const r = rule('R5')
    expect(levelProblem(r, { level: 1 }, { level: 2 }, 19, 20)).toBe('R5 can go to level 2 after 20 responses accepted unchanged. It has 19.')
    expect(levelProblem(r, { level: 1 }, { level: 2 }, 20, 20)).toBeNull()
    expect(levelProblem(r, { level: 1 }, { level: 3 }, 0, 20)).toBeNull()
    expect(levelProblem(r, { level: 2 }, { level: 2 }, 0, 20)).toBeNull()
    expect(levelProblem(r, { level: 2 }, { level: 0 }, 0, 20)).toBeNull()
    expect(levelProblem(rule('R19'), { level: 1, triageLevel: 1 }, { level: 1, triageLevel: 2 }, 0, 20)).toContain('R19')
    expect(levelProblem(rule('R9'), {}, {}, 0, 20)).toBeNull()
  })
})

describe('what the page says', () => {
  it('says where each rule stands, and never that something is stopped when it isn\'t', () => {
    const by = (s: string) => RULEBOOK.filter(r => rulebookState(r) === s).map(r => r.id).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
    expect(by('blocked')).toEqual(['R17', 'R33', 'R34'])
    expect(rule('R17').except).toMatch(/until they are next edited/)
    expect(by('part')).toEqual(['R5', 'R6', 'R8', 'R9', 'R10', 'R11', 'R14', 'R18', 'R24', 'R26', 'R27', 'R28', 'R29', 'R31', 'R35'])
    expect(by('built')).toEqual(['R25', 'R32', 'R37', 'R39'])
    expect(by('unbuilt')).toEqual([])
    expect(rule('R9').except).toMatch(/never logged aren't stopped/)
    expect(by('pending')).toEqual([])
    expect(by('partly')).toEqual(['R19', 'R30'])
    expect(by('measured')).toHaveLength(15)
  })
  it('says Not set where the plan names a limit and gives no figure', () => {
    const open = RULEBOOK.flatMap(r => (r.notSet ?? []).map(k => `${r.id}.${k}`))
    expect(open).toEqual(['R10.budgetCedis', 'R15.companyDays', 'R25.rewardCapCedis'])
    const r10 = rule('R10')
    expect(ruleLimitWords(r10, r10.limits[0]!, 0)).toBe('Not set')
    expect(ruleLimitWords(r10, r10.limits[0]!, 500)).toBe('GH₵500')
  })
})

describe('docs/code/71-rulebook.md lists the rules', () => {
  const doc = readFileSync(join(root, 'docs/code/71-rulebook.md'), 'utf8')
  const row = (r: BusinessRule) => `| ${[
    r.id, r.name, [r.measure, r.also].filter(Boolean).map(m => `\`${m}\``).join(', '),
    r.limits.map(f => `${f.label}: ${ruleLimitWords(r, f, r.defaults[f.key])}${f.kind === 'number' ? ` (${ruleLimitWords(r, f, f.min)} to ${ruleLimitWords(r, f, f.max)})` : ''}`).join('; ') || (r.kept ? `none of its own: ${r.kept.map(k => k.label).join('; ')}` : 'none: yes or no'),
    checkedWords(r), r.level === 'block' ? 'block' : r.level.map(b => b.target).join(', '), RULEBOOK_STATES[rulebookState(r)].label
  ].join(' | ')} |`
  it('has each as the registry has it, and none besides (paste the row it asks for)', () => {
    const rows = doc.split('\n').filter(l => /^\| R\d+ \|/.test(l))
    expect(rows).toEqual([...RULEBOOK].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1))).map(row))
  })
})
