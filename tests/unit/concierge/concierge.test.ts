/**
 * The concierge's shared rules (#61, D237, D239, D249, D251): what is taken
 * out before the model sees a message, the instructions every model gets,
 * how a turn's cost is counted against the cap, and the settings' bounds.
 */
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { CONCIERGE_LIMIT_RULES } from '../../../layers/concierge/shared/utils/conciergeRules'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DESK_PROMPTS } from '../../../layers/concierge/server/prompts/index'
import { conciergeWhatsAppTools,
  CONCIERGE_DEFAULTS, CONCIERGE_FIXED, CONCIERGE_LIMITS, CONCIERGE_TOOLS, availabilityDaysFor, capState, conciergeTools, cedisText, conciergeDiff, conciergeMonth, conciergeProblems,
  conciergeWithDefaults, costMicroUsd, microUsdToPesewas, planContextLine, scrubContact
} from '../../../layers/concierge/shared/utils/concierge'

describe('contact details never reach the model (D239)', () => {
  it.each([
    ['call me on 024 123 4567 please', 'call me on [number removed] please'],
    ['my number is +233 24 123 4567', 'my number is [number removed]'],
    ['0241234567', '[number removed]'],
    ['WhatsApp 00233-24-123-4567', 'WhatsApp [number removed]'],
    ['(024) 123-4567', '[number removed]']
  ])('a phone number: %s', (typed, sent) => {
    const r = scrubContact(typed)
    expect(r.text).toBe(sent)
    expect(r.removed).toEqual(['phone'])
  })
  it('an email, a booking code and a gift card code', () => {
    const r = scrubContact('email kofi.mensah+trip@example.com.gh about SNCH-7KQ2MD and my card SNX-4F7K-9QPA-ZZ12')
    expect(r.text).toBe('email [email removed] about [code removed] and my card [code removed]')
    expect(r.removed.sort()).toEqual(['code', 'email'])
  })
  it.each(['SNX-4F7K-9QPA-ZZ12', 'SNX 4F7K 9QPA ZZ12', 'SNX 4F7K9QPAZZ12', 'snx4f7k9qpazz12', 'SNCH-7KQ2MD', 'snch 7kq2md'])('a code typed as %s', (code) => {
    expect(scrubContact(`my code is ${code}, thanks`)).toEqual({ text: 'my code is [code removed], thanks', removed: ['code'] })
  })
  it('leaves dates, times, prices and group sizes alone', () => {
    const typed = 'Saturday 13/03/2027 at 10:30, 2027-03-13, for 12 people, under GH₵1,644 or 2,000 cedis, 6 of us'
    expect(scrubContact(typed)).toEqual({ text: typed, removed: [] })
  })
})

describe('cedis as the guest pages write them', () => {
  it('whole and part cedis', () => {
    expect(cedisText(164400)).toBe('GH₵1,644')
    expect(cedisText(35050)).toBe('GH₵350.50')
    expect(cedisText(751200)).toBe('GH₵7,512')
    expect(cedisText(12345678900)).toBe('GH₵123,456,789')
    expect(cedisText(null)).toBeNull()
  })
})

describe('the instructions every model gets (D237, D249)', () => {
  const p = DESK_PROMPTS['guests.planner'].text({ siteName: 'Show Up And Go', today: '2026-12-19' })
  it('speaks as I, in English, about trips only', () => {
    expect(p).toContain('Speak as "I"')
    expect(p).toContain('Never "we" or "our"')
    expect(p).toContain(CONCIERGE_FIXED.englishOnly)
    expect(p).toMatch(/Only trips/)
  })
  it('states facts only from a tool in the same turn, and copies amounts', () => {
    expect(p).toMatch(/unless a tool answered it in this turn/)
    expect(p).toMatch(/never add, multiply or round them yourself/)
  })
  it('says where Senchi honestly is, and never lakeside', () => {
    expect(p).toContain('about 90 minutes from Accra and 15 minutes\' drive from the lake')
    expect(p).toContain('It is not on the water: never call it lakeside, waterfront, lakefront or on the lake')
  })
  it('takes no money, holds nothing and asks for no contact details', () => {
    expect(p).toMatch(/cannot take payments, hold places or take contact details/)
  })
  it('is the same for every guest and turn (cacheable): nothing but the site name and date varies', () => {
    expect(DESK_PROMPTS['guests.planner'].text({ siteName: 'Show Up And Go', today: '2026-12-19' })).toBe(p)
  })
})

describe('the tools (D249)', () => {
  it('can read, price and change the plan, link and ask a person; never hold, book or pay', () => {
    expect(CONCIERGE_TOOLS.map(t => t.name)).toEqual(['list_occasions', 'get_occasion', 'search_experiences', 'get_experience', 'check_availability', 'price_plan', 'change_plan', 'plan_link', 'ask_a_person'])
    for (const t of CONCIERGE_TOOLS) expect(t.name).not.toMatch(/hold|book|pay/)
  })
  it('every tool has a case on the server, and the server has no tool the model is not told about', () => {
    const src = readFileSync('layers/concierge/server/utils/conciergeTools.ts', 'utf8')
    const cases = [...src.matchAll(/case '([a-z_]+)':/g)].map(m => m[1])
    expect(cases.sort()).toEqual([...new Set([...CONCIERGE_TOOLS, ...conciergeWhatsAppTools()].map(t => t.name))].sort())
  })
  it('the plan line carries no amount unless the engine gave one', () => {
    const line = planContextLine({ occasion: 'Lake day-out', date: '2027-03-13', guests: 2, stops: [{ label: 'Island cruise on the Volta', product: 'dodi-island-cruise' }] })
    expect(line).toBe('[The guest\'s plan on screen: Lake day-out, 2027-03-13, 2 people. Stops: Island cruise on the Volta (dodi-island-cruise).]')
    expect(line).not.toMatch(/GH₵/)
    expect(planContextLine({ occasion: 'Lake day-out', date: '2027-03-13', guests: 2, stops: [], totalText: 'GH₵1,644' })).toContain('The quote engine prices it at GH₵1,644.')
  })
})

describe('the cost of a turn and the cap (D239, D251)', () => {
  it('counts fresh, cached and written tokens at their own rates, rounded up', () => {
    // D239's conversation turn: 8,000 tokens in of which 6,000 cached, 300 out, at Haiku 5.5's prices
    expect(costMicroUsd({ inputTokens: 8000, cachedTokens: 6000, outputTokens: 300 }, CONCIERGE_DEFAULTS)).toBe(410)
    expect(costMicroUsd({ inputTokens: 10, cachedTokens: 50, outputTokens: 0 }, CONCIERGE_DEFAULTS)).toBe(1)
  })
  it('in pesewas at the setting rate, rounded up', () => {
    expect(microUsdToPesewas(1_000_000, CONCIERGE_DEFAULTS)).toBe(1280)
    expect(microUsdToPesewas(4920, CONCIERGE_DEFAULTS)).toBe(7)
  })
  it('near at the alert percent, over at the cap', () => {
    expect(capState(0, CONCIERGE_DEFAULTS)).toBe('ok')
    expect(capState(39_999, CONCIERGE_DEFAULTS)).toBe('ok')
    expect(capState(40_000, CONCIERGE_DEFAULTS)).toBe('near')
    expect(capState(50_000, CONCIERGE_DEFAULTS)).toBe('over')
    expect(capState(1, { ...CONCIERGE_DEFAULTS, capCedis: 0 })).toBe('over')
  })
  it('a month is its first day', () => {
    expect(conciergeMonth(new Date('2026-12-19T16:48:00Z'))).toBe('2026-12-01')
  })
})

describe('the settings (D251)', () => {
  it('fall back to the first values', () => {
    expect(conciergeWithDefaults(null)).toEqual(CONCIERGE_DEFAULTS)
    expect(conciergeWithDefaults({ capCedis: 800, usdToCedis: 'x' })).toEqual({ ...CONCIERGE_DEFAULTS, capCedis: 800 })
  })
  it('start at GH₵500 and 80%, at Haiku 5.5\'s prices and GH₵12.80 to the dollar', () => {
    expect(CONCIERGE_DEFAULTS).toEqual({ capCedis: 500, alertPercent: 80, inputUsdPerMillion: 0.10, cachedUsdPerMillion: 0.01, outputUsdPerMillion: 0.50, whatsappUsdPerMessage: 0.004, usdToCedis: 12.80 })
  })
  it('refuse values out of bounds', () => {
    expect(conciergeProblems(CONCIERGE_DEFAULTS)).toEqual([])
    expect(conciergeProblems({ ...CONCIERGE_DEFAULTS, capCedis: 500.5, alertPercent: 100, usdToCedis: 0 }).map(p => p.field)).toEqual(['capCedis', 'alertPercent', 'usdToCedis'])
  })
  it('say what changed', () => {
    expect(conciergeDiff(CONCIERGE_DEFAULTS, { ...CONCIERGE_DEFAULTS, capCedis: 600 })).toEqual(['Monthly cap (GH₵): 500 → 600'])
  })
})

describe('the limits (D237)', () => {
  it('20 messages a conversation, 5 conversations a browser a day, 20 seconds a turn', () => {
    expect(CONCIERGE_LIMITS).toMatchObject({ turnsPerConversation: 20, conversationsPerDevice: 5, timeoutSeconds: 20, messageChars: 500 })
  })
})

describe('the switch (D250): off unless both are set; the stand-in only on localhost outside production', async () => {
  const { conciergeEnv } = await import('../../../layers/concierge/server/utils/conciergeEnv')
  it('off with neither, with the switch alone, or with the key alone', () => {
    expect(conciergeEnv({})).toMatchObject({ enabled: false, keySet: false })
    expect(conciergeEnv({ NUXT_CONCIERGE_ENABLED: 'true' })).toMatchObject({ enabled: true, keySet: false })
    expect(conciergeEnv({ NUXT_CONCIERGE_API_KEY: 'k' })).toMatchObject({ enabled: false, keySet: true })
    expect(conciergeEnv({ NUXT_CONCIERGE_ENABLED: 'TRUE', NUXT_CONCIERGE_API_KEY: 'k' }).enabled).toBe(false)
    expect(conciergeEnv({ NUXT_CONCIERGE_ENABLED: 'true', NUXT_CONCIERGE_API_KEY: '  ' }).keySet).toBe(false)
  })
  it('Anthropic and Claude Haiku 5.5 unless told otherwise; an unknown provider is Anthropic', () => {
    expect(conciergeEnv({})).toMatchObject({ provider: 'anthropic', model: 'claude-haiku-5-5' })
    expect(conciergeEnv({ NUXT_CONCIERGE_PROVIDER: 'gemini' })).toMatchObject({ provider: 'gemini', model: 'gemini-3.5-flash-lite' })
    expect(conciergeEnv({ NUXT_CONCIERGE_PROVIDER: 'openai', NUXT_CONCIERGE_MODEL: 'gpt-x' })).toMatchObject({ provider: 'openai', model: 'gpt-x' })
    expect(conciergeEnv({ NUXT_CONCIERGE_PROVIDER: 'evil' }).provider).toBe('anthropic')
  })
  it('a stand-in base only on localhost, and never in production', () => {
    expect(conciergeEnv({ NUXT_CONCIERGE_API_BASE: 'http://localhost:4013' }).baseUrl).toBe('http://localhost:4013')
    expect(conciergeEnv({ NUXT_CONCIERGE_API_BASE: 'http://127.0.0.1:4013/' }).baseUrl).toBe('http://127.0.0.1:4013')
    expect(conciergeEnv({ NUXT_CONCIERGE_API_BASE: 'http://localhost:4013', NUXT_SITE_ENV: 'production' }).baseUrl).toBeUndefined()
    expect(conciergeEnv({ NUXT_CONCIERGE_API_BASE: 'https://evil.example.com' }).baseUrl).toBeUndefined()
    expect(conciergeEnv({ NUXT_CONCIERGE_API_BASE: 'http://localhost.evil.com:80' }).baseUrl).toBeUndefined()
  })
})

describe('the concierge\'s limits as settings (#665, D277)', () => {
  it('defaults to the limits as built, and the availability tool says the days set', () => {
    expect(CONCIERGE_LIMIT_RULES.defaults).toMatchObject({ turnsPerConversation: 20, conversationsPerDevice: 5, conversationsPerAddress: 30, modelCallsPerTurn: 6, messageChars: 500, replyChars: 1200, maxOutputTokens: 500, timeoutSeconds: 20, availabilityDays: 14 })
    const avail = (n?: number) => conciergeTools(n).find(t => t.name === 'check_availability')!
    expect(avail()).toEqual(CONCIERGE_TOOLS.find(t => t.name === 'check_availability'))
    expect(avail(7).description).toContain('day by day for 1 to 7 days')
    expect((avail(7).parameters as { properties: { days: { maximum: number } } }).properties.days.maximum).toBe(7)
    expect(conciergeTools(7).map(t => t.name)).toEqual(CONCIERGE_TOOLS.map(t => t.name))
  })
  it('never runs an availability look for more days than set, whatever the model asks', () => {
    expect(availabilityDaysFor(30, 3)).toBe(3)
    expect(availabilityDaysFor(2, 3)).toBe(2)
    expect(availabilityDaysFor(-3, 3)).toBe(1)
    expect(availabilityDaysFor('abc', 3)).toBe(1)
    expect(availabilityDaysFor(undefined, 3)).toBeUndefined()
    expect(availabilityDaysFor(30)).toBe(14)
  })
  it('keeps room in a reply for what the model may write', () => {
    expect(checkRules(CONCIERGE_LIMIT_RULES, { ...CONCIERGE_LIMIT_RULES.defaults, replyChars: 900 })).toEqual({ error: 'Characters kept of one reply must be at least twice the tokens the model may write a call.' })
    expect(checkRules(CONCIERGE_LIMIT_RULES, { ...CONCIERGE_LIMIT_RULES.defaults, timeoutSeconds: 21 })).toHaveProperty('error')
  })
})

describe('the concierge on WhatsApp (#61, D238, D302)', () => {
  const tools = conciergeWhatsAppTools()
  it('has the planner\'s tools but the one that needs a screen, and a way to say it didn\'t understand', () => {
    expect(tools.map(t => t.name)).not.toContain('change_plan')
    expect(tools.map(t => t.name)).toContain('not_understood')
    expect((tools.find(t => t.name === 'price_plan')!.parameters as { required: string[] }).required).toContain('occasion')
    // Nothing that books, holds, pays or reads a booking
    expect(tools.some(t => /book|hold|pay|refund|cancel/.test(t.name))).toBe(false)
  })
  it('keeps the planner\'s rules on facts and on where Senchi is, and answers only about our trips', () => {
    const p = DESK_PROMPTS['guests.whatsapp'].text({ siteName: 'Site', today: '2026-12-24' })
    const web = DESK_PROMPTS['guests.planner'].text({ siteName: 'Site', today: '2026-12-24' })
    for (const rule of ['Never state a price, total, deposit', 'It is not on the water']) {
      expect(p).toContain(rule)
      expect(web).toContain(rule)
    }
    expect(p).toMatch(/For anything else, answer in one short sentence/)
    expect(p).not.toContain('change_plan')
  })
})
