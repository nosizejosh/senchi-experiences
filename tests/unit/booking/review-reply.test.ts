import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { draftReply, fillReply, googleLink, offersGoogle, replyProblem, replyState, REPLY_LETTERS, REVIEW_REPLY_RULES, stillAbout } from '../../../layers/booking/shared/utils/reviewReply'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { activityFacts } from '../../../layers/activity/shared/utils/activity'
import { controlLines, ruleControl, type ControlPart } from '../../../layers/rules/shared/utils/controlRoom'
import { limitsToUse, RULEBOOK } from '../../../layers/rules/shared/utils/rulebook'
import { WHY_NOT } from '../../../layers/rules/shared/measures/sums'

/** Answering what guests write, and offering Google (#1098, D492). What it does on the running site is scripts/review-reply-check.mjs */
describe('off until somebody switches it on', () => {
  it('both switches start off, and Google is offered from 4 stars, a setting from 1 to 5', () => {
    expect(REVIEW_REPLY_RULES.defaults).toEqual({ replies: 'off', google: 'off', googleFrom: 4, writer: 'ours' })
    for (const googleFrom of [0, 6]) expect(checkRules(REVIEW_REPLY_RULES, { replies: 'off', google: 'on', googleFrom, writer: 'ours' })).toHaveProperty('error')
    expect(checkRules(REVIEW_REPLY_RULES, { replies: 'on', google: 'on', googleFrom: 1, writer: 'desk' })).toHaveProperty('settings')
  })
  it('whoever switches it on reads what Google says about asking only happy guests', () => {
    expect(REVIEW_REPLY_RULES.reviewNote).toMatch(/Google doesn't allow a business to ask only its happy guests/)
  })
})

describe('the Google step', () => {
  const on = { google: 'on' as const, googleFrom: 4 }
  it('comes after a good rating: something rated, and nothing under the setting', () => {
    expect([[5], [4, 5], [4, null], [5, 3], [1], [null], []].map(s => offersGoogle(s, on))).toEqual([true, true, true, false, false, false, false])
    expect(offersGoogle([5], { ...on, google: 'off' })).toBe(false)
    expect([[1], [5, 1], [null]].map(s => offersGoogle(s, { ...on, googleFrom: 1 }))).toEqual([true, true, false])
  })
  it('takes Google\'s own links', () => {
    expect(googleLink(' https://g.page/r/CbX3-example_1/review ')).toBe('https://g.page/r/CbX3-example_1/review')
    expect(googleLink('g.page/r/CbX3/review')).toBe('https://g.page/r/CbX3/review')
    for (const ok of ['https://search.google.com/local/writereview?placeid=ChIJ123', 'https://maps.app.goo.gl/AbC123', 'https://www.google.com/maps/place/Senchi+Retreat/@6.2,0.08', 'https://maps.google.com/?cid=123456789']) expect(googleLink(ok), ok).toBe(ok)
  })
  it('and nobody else\'s, however it is dressed', () => {
    for (const no of ['', 'http://g.page/r/x/review', 'https://g.page.evil.com/r/x/review', 'https://evil.com/g.page/r/x/review', 'https://g.page@evil.com/r/x/review', `https://user:${'pw'}@g.page/r/x/review`, 'https://g.page:8443/r/x/review', 'javascript:alert(1)', 'https://www.google.com/url?q=https://evil.com', 'https://google.com/search?q=senchi', 'https://maps.google.com/url?q=https://evil.com', 'https://maps.google.com/', 'https://maps.google.com/?cid=x&q=https://evil.com', 'https://search.google.com/local/writereview', 'https://sites.google.com/view/x', 'https://goo.gl/abc', `https://g.page/r/${'x'.repeat(600)}/review`]) expect(googleLink(no), no).toBeNull()
  })
})

describe('the words it drafts', () => {
  const at = (...stars: number[]) => draftReply(stars.map((s, i) => ({ name: ['Lake cruise', 'Gorge walk', 'Lunch'][i]!, stars: s })), 'Test Brand')
  it('follow the lowest stars, and name each stop once', () => {
    expect(at(5)).toContain('about Lake cruise. I\'ve read it with care, and I\'m glad you came.')
    expect(at(5, 4, 5)).toContain('about Lake cruise, Gorge walk and Lunch.')
    expect(at(3)).toContain('What is the one thing that would have made it better?')
    expect(at(5, 2)).toContain('I\'m sorry about Lake cruise and Gorge walk.')
    expect(draftReply([{ name: 'Lunch', stars: 4 }, { name: 'Lunch', stars: 5 }], 'X')).toContain('about Lunch. ')
  })
  it('take a stop\'s own brackets off its name, or it would read as a gap', () => {
    const d = draftReply([{ name: 'Kayak [double]', stars: 5 }], 'X')
    expect(d).toContain('about Kayak double.')
    expect(replyProblem(d)).toBeNull()
  })
  it('promise no money, ask for no other rating, never say "we", and can go as they are', () => {
    for (const s of [1, 2, 3, 4, 5]) {
      expect(at(s), String(s)).not.toMatch(/refund|money|GH₵|free|discount|star|rating|google|\b(we|our|us)\b/i)
      expect(at(s)).toMatch(/^Hello \[guest\],\n\n[\s\S]+\n\n\[sender\], Test Brand$/)
      expect(replyProblem(at(s))).toBeNull()
    }
  })
  it('have the names put in as they are copied: a first name, or none', () => {
    expect(fillReply('Hello [guest],\n\n[sender], X', { guest: 'Ama Mensah', sender: 'Josh' })).toBe('Hello Ama,\n\nJosh, X')
    expect(fillReply('Hello [guest],\n\n[sender], X', { guest: ' ', sender: null })).toBe('Hello there,\n\nYours, X')
  })
  it('can\'t go empty, too long, or with a gap left in', () => {
    expect(replyProblem('  ')).toMatch(/empty/)
    expect(replyProblem('x'.repeat(REPLY_LETTERS + 1))).toMatch(/over 1,500 letters/)
    expect(replyProblem('Hello [guest], I\'ll ring on [day].')).toMatch(/\[day\] is still in it/)
  })
})

describe('what one answers', () => {
  const covers = [{ rating: 'a', at: '1', stars: 5 }, { rating: 'b', at: '2', stars: 4 }]
  const now = (...x: Array<[string, string, number]>) => x.map(([ratingId, at, stars]) => ({ ratingId, at, stars }))
  it('is each rating by itself: more words, fewer, newer or other stars all need another', () => {
    expect(stillAbout(covers, now(['b', '2', 4], ['a', '1', 5]))).toBe(true)
    for (const x of [now(['a', '1', 5]), now(['a', '1', 5], ['b', '2', 4], ['c', '3', 5]), now(['a', '1', 5], ['b', '9', 4]), now(['a', '1', 1], ['b', '2', 4]), now()]) expect(stillAbout(covers, x)).toBe(false)
  })
})

describe('where one is', () => {
  it('is its own status and its approval\'s', () => {
    const s = (status: Parameters<typeof replyState>[0]['status'], approval: string | null) => replyState({ status, approval })
    expect([s('written', 'waiting'), s('written', 'doing'), s('written', 'declined'), s('written', null), s('written', 'expired'), s('written', 'withdrawn'), s('written', 'failed')]).toEqual(['waiting', 'waiting', 'declined', 'to_ask', 'to_ask', 'to_ask', 'to_ask'])
    expect([s('ready', 'approved'), s('sent', 'approved'), s('dropped', 'declined')]).toEqual(['ready', 'sent', null])
  })
})

describe('R29\'s clock in the control room', () => {
  const r29 = RULEBOOK.find(r => r.id === 'R29')!
  const p = (part: string, value: number | null, unit: string, why: keyof typeof WHY_NOT | null = null): ControlPart => ({ part, name: null, value, unit, top: null, bottom: null, why, words: why ? WHY_NOT[why] : String(value) })
  const at = (reply: ControlPart, limits = {}) => ruleControl(controlLines('R29', { limits: limitsToUse(r29, limits), parts: [p('', 10_000, 'bp'), reply], day: '2027-05-10', minute: 0, nearPercent: 10, stopSoonDays: 60, asking: true }))
  it('is red past 48 hours by default, close from 44, and follows the rule\'s limit', () => {
    expect([10, 43, 44, 48, 49].map(h => at(p('reply', h, 'hours')))).toEqual(['green', 'green', 'amber', 'amber', 'red'])
    expect(at(p('reply', 25, 'hours'), { replyHours: 24, askLevel: 1, replyLevel: 1 })).toBe('red')
  })
  it('says nothing against the rule with nobody waiting, or switched off', () => {
    expect([at(p('reply', null, 'hours', 'none_waiting')), at(p('reply', null, 'hours', 'replies_off'))]).toEqual(['green', 'green'])
  })
})

describe('nothing in it sends or touches a rating (D88)', () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const f = join(dir, n); return statSync(f).isDirectory() ? files(f) : [f] })
  const mine = files('layers/booking').filter(f => /review-?(reply|replies|link)/i.test(f))
  const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/[^\n]*/g, '')
  const DRAFT = 'layers/booking/server/utils/reviewReplyDraft.ts'
  it('no file of it reaches an email, a text, WhatsApp, a push, a model or another site', () => {
    expect(mine.length).toBeGreaterThan(12)
    for (const f of mine) expect(f === DRAFT ? code(f).replace(/askDesk/g, '') : code(f), f).not.toMatch(/resendInstance|emails\.send|notifyGuest|sendToPhone|sendTemplate|sendSms|alertTeam|tellTeam|sendPush|sendWhatsApp|mailto:|wa\.me|askDesk|(?<![$\w])fetch\(|ofetch|https?\.request|\$fetch(?:<[^(]*>)?\(\s*(?!['"`]\/api\/)/)
  })
  it('but for the draft, which asks one desk through the gateway with no tool, and hands its words to the same approval (#1361)', () => {
    expect(mine).toContain(DRAFT)
    const text = code(DRAFT)
    expect(text.match(/askDesk\(/g)).toHaveLength(1)
    expect(text).toMatch(/desk: 'growth', prompt: 'growth\.reply',[\s\S]{0,200}outside: \[\{ what: '[^']+', text: ask\.theirs \}\], tools: \[\],/)
    expect(text).not.toMatch(/\.(?:insert|update|delete)\(|askApproval/)
    expect(code('layers/booking/server/utils/reviewReplyWork.ts').match(/deskDraft\(/g)).toHaveLength(1)
  })
  it('the team\'s email never has the draft, which may say what the guest wrote: forgetting them can\'t reach an email (#1361)', () => {
    expect(code('layers/booking/server/utils/reviewReplyApproval.ts')).toMatch(/\n {2}mail: 'The draft is in System → Approvals, beside what they wrote\.',/)
    const inbox = code('layers/rules/server/approvals/approvals.ts')
    const told = inbox.slice(inbox.indexOf('const news = '), inbox.indexOf('return { expired, cut, withdrawn }'))
    expect(told).toContain('${kindOf(a.kind).mail ?? a.will}')
    expect(told.match(/a\.will|a\.input/g)).toEqual(['a.will'])
  })
  it('and none writes to a rating: `trip_rating` is only read', () => {
    for (const f of mine) expect(code(f), f).not.toMatch(/(update|insert|delete)\(tripRating\)|(update|insert into|delete from) trip_rating/i)
  })
  it('a reply is ready in one place, by the approval that claimed it, and sent in one, by a person', () => {
    const server = mine.filter(f => f.includes('/server/'))
    expect(server.flatMap(f => [...code(f).matchAll(/status: 'ready'/g)].map(() => f))).toEqual(['layers/booking/server/utils/reviewReplyApproval.ts'])
    expect(server.flatMap(f => [...code(f).matchAll(/status: 'sent'/g)].map(() => f))).toEqual(['layers/booking/server/utils/reviewReplyWork.ts'])
    expect(code('layers/booking/server/utils/reviewReplyApproval.ts')).toMatch(/async act\(a, by\) \{[\s\S]*?set\(\{ status: 'ready'[\s\S]*?eq\(reviewReply\.status, 'written'\), eq\(reviewReply\.approvalId, a\.id\)/)
  })
  it('the queues a rating wakes are the jobs\' own names', () => {
    const name = (f: string, k: string) => new RegExp(`export const ${k} = '([^']+)'`).exec(readFileSync(f, 'utf8'))?.[1]
    expect(name('layers/booking/server/utils/reviewReplyNudge.ts', 'LOW_RATING_QUEUE')).toBe(name('layers/rules/server/utils/correctiveActionLook.ts', 'CORRECTIVE_QUEUE'))
  })
  it('the event log keeps the reply\'s id alone', () => {
    expect(activityFacts({ item: '01a22222-2222-7222-8222-222222222222' }).left).toEqual([])
  })
})
