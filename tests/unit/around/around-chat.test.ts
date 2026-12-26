/** People around, slice 2: what is left out of a message, and what is never open or said by accident (#982, D409, D410) */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cleanChat, leftOutWords } from '../../../layers/around/shared/utils/aroundChat'
import { aroundNews } from '../../../layers/around/shared/utils/aroundNews'
import { AROUND_RULES } from '../../../layers/around/shared/utils/aroundRules'

const read = (f: string) => readFileSync(f, 'utf8')

describe('what is left out of a message', () => {
  it.each([
    'my number is 0245550199', '+233 24 555 0199', '024-555-0199', '0 2 4 5 5 5 0 1 9 9', '(024) 555 0199 call me', '024.555.0199', '０２４５５５０１９９',
    'zero two four five five five zero one nine nine', 'oh two four, triple five, zero one double nine', '024', '555 0199',
    '024–412–3456', '024:412:3456', '0244 then 123 456', '0️⃣2️⃣4️⃣4️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣', '02.44.55.50.19', '+233244123456', '10:30 or call 0245550199'
  ])('a number: %s', (t) => {
    const { text, left } = cleanChat(t)
    expect(left).toEqual(['number'])
    expect(text).toContain('[number left out]')
    expect(text).not.toMatch(/\d{3}|five five|\d\D?\d\D?\d\D?\d\D?\d/)
  })
  it.each(['ama@example.com', 'ama.k @ gmail.com', 'ama at gmail dot com', 'ama (at) yahoo.com'])('an email: %s', (t) => {
    const { text, left } = cleanChat(`write to ${t} please`)
    expect(left).toEqual(['email'])
    expect(text).not.toMatch(/ama|gmail|yahoo|example/)
  })
  it.each(['https://evil.example/pay?x=1', 'www.somewhere.org', 'wa.me/abc', 'instagram.com/ama', '@ama_k', 'I am on insta, @ama.k', 'my IG is ama_k', 'snap: ama_k99', 'instagram ama.k'])('a link or a handle: %s', (t) => {
    const { text, left } = cleanChat(t)
    expect(left).toEqual(['link'])
    expect(text).not.toMatch(/evil|somewhere|wa\.me|instagram\.|ama/)
  })
  it('leaves what people really say', () => {
    for (const t of ['Are you doing the lake on Saturday too?', 'See you at 07:30, there are 4 of us', 'It was GH₵235 a person', 'On 14 March 2027 at 10:00', 'One or two of us, maybe three', 'Room for 2? We are at the gate.', 'Ha, fair.Let\'s go',
      'See you at live music', 'Dinner @ 7. Bring water', 'We are here 27/12 - 30/12', '27/12/2026', '2026-12-27', '10.30-12.00', 'Free 10.30, 11.30', '150', '2027', 'Meet @noon', 'Meet @ the gate', 'My insta is private', 'There are 3 of us, 2 kids, 1 dog and 4 bags', 'It was 1200 then, 3400 now']) expect(cleanChat(t), t).toEqual({ text: t, left: [] })
  })
  it('says what it left out, tidies, and takes nothing for an answer', () => {
    expect(leftOutWords(cleanChat('0245550199 or ama@example.com').left)).toBe('an email and a phone number')
    expect(cleanChat('  hi \u200B there  ').text).toBe('hi there')
    expect(cleanChat('   ').text).toBe('')
    expect(cleanChat(null).text).toBe('')
  })
  it('a message at its longest fits the database, whatever is put in its place', () => {
    for (const t of ['@ab '.repeat(125), 'a.co '.repeat(100), '024 '.repeat(125)]) expect(cleanChat(t.slice(0, 500)).text.length, t.slice(0, 8)).toBeLessThanOrEqual(1000)
  })
})

describe('the two messages', () => {
  const brand = { name: 'Smoke Days Out', short: 'SmokeDays' } as never
  it.each(['around_ask', 'around_yes'] as const)('%s names nobody, no place and no time', (kind) => {
    const m = aroundNews(kind, { brand, base: 'https://example.test', path: 'SNCH-ABC?token=t' })
    for (const t of [m.text, m.sms]) expect(t).toContain('https://example.test/around/SNCH-ABC?token=t')
    expect(read('layers/around/shared/utils/aroundNews.ts')).not.toMatch(/firstName|partner|startTime|onDate|meet:/)
    expect(m.template.name).toBe('around_news')
  })
})

describe('what is never open or said by accident', () => {
  it('ships off, and waiting for the lawyer', () => expect(AROUND_RULES.defaults).toMatchObject({ open: 'off', lawyer: 'waiting' }))
  it('a chat ends with its table, its stop or the seat', () => expect(read('layers/around/server/utils/aroundChat.ts')).toMatch(/\|\| pair\.ask\.withdrawnAt \|\| !pair\.standing \? 'seat'/))
  it('somebody who has gone reads the same however they went: off, cancelled, hidden, or having blocked me', () => {
    const src = read('layers/around/server/utils/aroundChat.ts')
    expect(src).toMatch(/!here\(other, theirTrip\) \|\| apart\([^)]*\) \? 'gone'/)
    expect(src).not.toMatch(/closed: 'hidden'|'they_blocked'/)
  })
  it('the paused page never says that somebody reported them', () => {
    const page = read('layers/around/app/pages/around/[code]/index.vue')
    const words = /hidden: '((?:[^'\\]|\\.)*)'/.exec(page)![1]!
    expect(words).toContain('paused')
    expect(words).not.toMatch(/report|chat|complain/i)
  })
  it('nor does a guest\'s own copy, or an alert say who', () => {
    expect(read('layers/around/server/utils/aroundForget.ts')).not.toMatch(/aroundReport\.aboutPersonId/)
    const alerts = read('layers/around/server/utils/aroundReports.ts')
    const sending = alerts.slice(alerts.indexOf('export async function sendReportAlerts'), alerts.indexOf('const about = alias'))
    expect(sending).not.toMatch(/firstName|\bcode\b|aroundMessage/)
  })
})
