import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { agreedToWhatsApp, comeBackMessage } from '../../../layers/messaging/shared/utils/comeBackMessage'
import { COME_BACK_KEYS, COME_BACK_RULES, COME_BACKS, comeBackKeyOf, COMES_ROUND } from '../../../layers/messaging/shared/utils/comeBackRules'
import { templateDefinition } from '../../../layers/messaging/shared/utils/templates'
import { playbook, PLAYBOOK_RULES, PLAYBOOKS } from '../../../layers/rules/server/playbooks/registry'
import { judge } from '../../../layers/rules/server/playbooks/judge'
import { businessRule, limitsToUse } from '../../../layers/rules/shared/utils/rulebook'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { siteBrand } from '../../../layers/themes/shared/utils/siteBrand'

/** Come-back messages (#1099, D510, D511): the data, the words and the settings. Who is picked and what is sent is scripts/come-back-check.mjs's */
describe('the come-back rules are data (D510)', () => {
  it('each is one playbook of R11, off to start, and every R11 playbook is one of them', () => {
    expect(PLAYBOOKS.filter(p => p.action === 'send_come_back').map(p => p.id)).toEqual(COME_BACK_KEYS.map(k => COME_BACKS[k].playbook))
    for (const k of COME_BACK_KEYS) {
      const p = playbook(COME_BACKS[k].playbook)!
      expect([p.rule, p.when.map(t => `${t.measure} ${t.part}`)], k).toEqual(['R11', [`come_backs_due ${k}`]])
      expect(PLAYBOOK_RULES.defaults[p.id], k).toBe('off')
      expect(comeBackKeyOf(p.id)).toBe(k)
    }
    expect([comeBackKeyOf('refunds-pause'), comeBackKeyOf('come-back-everyone')]).toEqual([null, null])
  })
  it('a run starts when one person is due and is over when nobody is; a company\'s goes by the companies\' level', () => {
    const limits = limitsToUse(businessRule('R11')!, null)
    const at = (part: string, value: number, open: string[] = []) => judge(playbook(`come-back-${part}`)!, [{ measure: 'come_backs_due', day: '2028-02-14', part, value, unit: 'count', why: null }], limits, open).map(v => `${v.subject}|${v.state}`)
    expect([at('quiet', 0), at('quiet', 1), at('quiet', 0, [''])]).toEqual([['|clear'], ['|crossed'], ['|clear']])
    expect(PLAYBOOKS.filter(p => p.rule === 'R11').map(p => p.breach)).toEqual(['level', 'companiesLevel', 'level'])
  })
  it('the occasions whose day comes round are ones we have', () => {
    const slugs = (JSON.parse(readFileSync('seeds/themes.json', 'utf8')).themes as Array<{ slug: string }>).map(t => t.slug)
    expect(COMES_ROUND.length).toBeGreaterThan(0)
    expect(COMES_ROUND.filter(o => !slugs.includes(o))).toEqual([])
  })
})

describe('when each goes is a setting (D267)', () => {
  it('starts as Josh asked: a year, eleven months, ninety days', () => {
    expect(COME_BACK_RULES.defaults).toMatchObject({ anniversaryMonths: 12, companyMonths: 11, quietDays: 90 })
    expect(checkRules(COME_BACK_RULES, COME_BACK_RULES.defaults)).toEqual({ settings: COME_BACK_RULES.defaults })
  })
  it('refuses what is out of bounds', () => {
    for (const [k, v] of Object.entries({ anniversaryMonths: 9, companyMonths: 15, quietDays: 29, windowDays: 31, mostPerDay: 0, replyDays: 6 })) expect(checkRules(COME_BACK_RULES, { ...COME_BACK_RULES.defaults, [k]: v }), k).toHaveProperty('error')
  })
  it('once a year and only with a yes to offers aren\'t settings: nothing can switch them off', () => {
    expect(COME_BACK_RULES.fields.map(f => f.key)).toEqual(['anniversaryMonths', 'companyMonths', 'quietDays', 'windowDays', 'mostPerDay', 'replyDays'])
  })
})

describe('what they say', () => {
  it('the day of their own trip and a link, never a name, a code or a price', () => {
    const m = comeBackMessage('anniversary', { onDate: '2027-02-13', slug: 'anniversary-or-birthday' })
    expect(m).toEqual({ type: 'template', name: 'come_back_anniversary', body: [siteBrand().name, 'Sat 13 Feb 2027'], link: 'anniversary-or-birthday' })
    expect(comeBackMessage('company', { onDate: '2027-03-12', slug: 'stay-by-the-volta' })).toMatchObject({ name: 'come_back_company', body: [siteBrand().name, 'Fri 12 Mar 2027'], link: 'stay-at-senchi' })
    expect(comeBackMessage('quiet', { onDate: '2027-02-13', slug: 'lake-day-out' })).toMatchObject({ name: 'come_back_quiet', link: 'plan' })
  })
  it('each is marketing, says why they got it and how to stop, and claims no span of time a setting could make untrue', () => {
    for (const k of COME_BACK_KEYS) {
      const d = templateDefinition(COME_BACKS[k].template)
      expect(d.category, k).toBe('MARKETING')
      expect(d.body, k).toMatch(/You said yes to our offers: reply STOP and we stop writing on WhatsApp\.$/)
      expect(d.body, k).not.toMatch(/\b(year|months?|days ago|ninety|eleven)\b/i)
    }
  })
  it('only words that name WhatsApp are a yes to it, in the sentence ticked and not the offers line under it', () => {
    expect(['Message me on WhatsApp, by text or by email when Lake day-out can be booked.', 'Email or WhatsApp me when Honeymoon trips open.'].map(agreedToWhatsApp)).toEqual([true, true])
    expect([null, '', 'Email me when it opens.', 'Email me when it opens.\nAlso send me WhatsApp offers.'].map(agreedToWhatsApp)).toEqual([false, false, false, false])
  })
})
