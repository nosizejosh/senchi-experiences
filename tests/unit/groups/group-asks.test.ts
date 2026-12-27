import { describe, expect, it } from 'vitest'
import { planNews, type PlanNews } from '../../../layers/groups/shared/utils/groupNews'
import { GROUP_RULES } from '../../../layers/groups/shared/utils/groupRules'
import { JOIN_WAYS } from '../../../layers/groups/shared/utils/joinWays'

const brand = { name: 'Test Brand', short: 'TB' } as never
const news = (kind: PlanNews, o: { date?: string | null, people?: number } = {}) => planNews(kind, { brand, base: 'https://site.test', code: 'abcdefghjkmn', date: o.date === undefined ? '2027-03-13' : o.date, people: o.people ?? 1 })

describe('asking to join a shared plan (#1130, D428)', () => {
  it('starts every new plan as anyone with the link, as before', () => {
    expect(GROUP_RULES.defaults.joinBy).toBe('link')
  })
  it('explains both ways in, never one alone', () => {
    expect(JOIN_WAYS.map(w => w.value)).toEqual(['link', 'ask'])
    for (const w of JOIN_WAYS) expect(w.words.length).toBeGreaterThan(80)
  })
  it('says how many ask, in one message', () => {
    expect(news('plan_asked').sms).toBe('TB: someone asks to join your trip on Sat 13 March. Let them in, or say not this time. https://site.test/g/abcdefghjkmn')
    expect(news('plan_asked', { people: 3 }).sms).toContain('3 people ask to join your trip')
  })
  it('gives no day away on a surprise (D180)', () => {
    for (const kind of ['plan_asked', 'plan_let_in', 'plan_not_this_time', 'plan_opened'] as const) expect(news(kind, { date: null }).sms).not.toMatch(/\d{1,2} March| on /)
  })
  it('goes as one approved template, whatever the news', () => {
    for (const kind of ['plan_asked', 'plan_let_in', 'plan_not_this_time', 'plan_opened'] as const) expect(news(kind).template.name).toBe('plan_news')
  })
})
