/**
 * Leads for the atlas (#1111, D499, D500): what is kept of a page, what is
 * counted of what guests look for, and who may do anything with either.
 * `scripts/atlas-leads-check.mjs` tries it on a real server with a stand-in model.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alreadyHave, answeredBy, ASK_VIAS, askTopics, deskLeadProblem, interestWhy, kindOfTopic, leadAbout, leadPageProblem, mostLike, readLeads, topicsIn, wantedOf, wantedWhy, WISH_TOPICS } from '../../../layers/field/shared/utils/atlasDiscovery'
import { ATLAS_DISCOVERY_RULES } from '../../../layers/field/shared/utils/atlasDiscoveryRules'

const root = join(__dirname, '../../..')
const text = (f: string) => readFileSync(join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '')
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'server', 'layers', 'app'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => /\.(ts|vue)$/.test(f))
const KINDS = ['water', 'craft', 'food', 'farm', 'culture', 'nature', 'nightlife', 'play']
const PAGE = 'Boti Falls. Twin waterfalls in a forest near Koforidua, open June to October. Entry GHS 40. Ask for Kwame Ofori at the gate, 024 555 0143. Auntie Esi\'s Kitchen teaches you to pound fufu.'
const lead = (o: Record<string, string> = {}) => Object.entries({ LEAD: 'Boti Falls', KIND: 'nature', QUOTE: 'Twin waterfalls in a forest near Koforidua', WHERE: 'Koforidua', WHEN: 'June to October', WHY: 'You see two waterfalls side by side.', ...o }).map(([k, v]) => `${k}: ${v}`).join('\n')
const read = (reply: string, most = 8) => readLeads(reply, PAGE, KINDS, most)

describe('a lead is what the page says (D499)', () => {
  it('kept with the page\'s own words, place and season', () => {
    expect(read(lead())).toEqual({ leads: [{ name: 'Boti Falls', category: 'nature', quote: 'Twin waterfalls in a forest near Koforidua', where: 'Koforidua', when: 'June to October', why: 'You see two waterfalls side by side.' }], dropped: 0 })
  })
  it.each([['a name that isn\'t on it', { LEAD: 'Umbrella Rock' }], ['a kind we don\'t have', { KIND: 'shopping' }], ['somebody\'s name', { LEAD: 'Kwame Ofori' }], ['a word that is only a sort of place', { LEAD: 'waterfalls' }], ['a name with a number taken out of it', { LEAD: 'at the gate, [number removed]' }]])('left out: %s', (_, o) => {
    expect(read(lead(o as unknown as Record<string, string>))).toEqual({ leads: [], dropped: 1 })
  })
  it.each([
    ['a quote that isn\'t on it', { QUOTE: 'The finest falls in Africa' }, 'quote'], ['a quote with a price', { QUOTE: 'open June to October. Entry GHS 40' }, 'quote'], ['a quote that names somebody', { QUOTE: 'Ask for Kwame Ofori at the gate' }, 'quote'],
    ['a place it doesn\'t give', { WHERE: 'Tamale' }, 'where'], ['a season it doesn\'t give', { WHEN: 'every Sunday' }, 'when'], ['none', { WHEN: 'none' }, 'when'],
    ['a place that is somebody', { WHERE: 'Kwame Ofori' }, 'where'], ['a season with a price', { WHEN: 'open June to October. Entry GHS 40' }, 'when'], ['a reason with a price in words', { WHY: 'It costs forty a head.' }, 'why'], ['a reason at half price', { WHY: 'You get in at half price.' }, 'why'], ['a reason with praise', { WHY: 'It is the safest and official.' }, 'why'],
    ['a reason with a price', { WHY: 'It is only GHS 40.' }, 'why'], ['a reason with a figure', { WHY: 'It is open 24 hours.' }, 'why'], ['a reason that names somebody', { WHY: 'Kwame Ofori shows you round.' }, 'why'], ['a reason with a link', { WHY: 'See https://example.com for more.' }, 'why']
  ])('the lead stays without %s', (_, o, gone) => {
    const { leads } = read(lead(o as unknown as Record<string, string>))
    expect(leads).toHaveLength(1)
    expect(leads[0]![gone as 'quote']).toBeNull()
  })
  it('a business called by its owner\'s name is a lead', () => {
    expect(read(lead({ LEAD: 'Auntie Esi\'s Kitchen', KIND: 'food', QUOTE: 'Auntie Esi\'s Kitchen teaches you to pound fufu', WHERE: 'none', WHEN: 'none', WHY: 'You pound fufu yourself.' })).leads[0]).toMatchObject({ name: 'Auntie Esi\'s Kitchen', quote: 'Auntie Esi\'s Kitchen teaches you to pound fufu', where: null })
  })
  it('a name said to be the place lets nobody into the quote', () => {
    expect(read(lead({ WHERE: 'Kwame Ofori', QUOTE: 'Ask for Kwame Ofori at the gate', WHY: 'Kwame Ofori shows you round.' })).leads[0]).toMatchObject({ quote: null, where: null, why: null })
  })
  it('prices however they are put, and ordinary sentences', () => {
    const says = (words: string) => readLeads(lead({ QUOTE: words, WHERE: 'none', WHEN: 'none' }), `${PAGE} ${words}`, KINDS, 1).leads[0]!.quote
    for (const w of ['Entry 40GHS for all', 'Entry is 40 per head', 'It is 40 each at the door', 'Entry fee at the gate', 'You pay 40 cedis there', 'It is $4 at the gate', 'half price on Mondays', 'GH₵40 at the gate', 'It costs forty to enter', '40 bucks at the door', 'Adults 40, children 20 at the gate', 'Entry: 50 per adult', 'Entry is Gh40 for all', 'Come and find us at botifalls.com today']) expect(says(w), w).toBeNull()
    for (const w of ['Weavers show their looms every day', 'You walk to the falls through cocoa', 'Two canoes leave at dawn', 'The durbar is in November', 'Boats cross from Akosombo to Dodi', 'A museum of beads and glass', 'Guides walk with you for 3 hours', 'Drummers teach you a rhythm', 'Climb 300 steps to the top', 'A bridge 40 metres above the trees', 'Open since 1965 to visitors', 'Taste palm wine from the tree']) expect(says(w), w).toBe(w)
  })
  it('a desk outside the app is held to the same', () => {
    const l = { name: 'Boti Falls', quote: 'Twin waterfalls in a forest', why: 'You see two waterfalls.' }
    expect(deskLeadProblem(l)).toBeNull()
    for (const o of [{ name: 'Kwame Ofori' }, { quote: 'Ask for Kwame Ofori at the gate' }, { quote: 'Entry GHS 40 at the gate' }, { why: 'Esther Addo shows you round.' }, { why: 'It is the best and safest.' }, { why: 'See https://example.com' }]) expect(deskLeadProblem({ ...l, ...o }), JSON.stringify(o)).toMatch(/person/)
  })
  it('one of each, and no more than asked for', () => {
    expect(read(`${lead()}\n${lead({ LEAD: 'BOTI FALLS' })}`)).toMatchObject({ leads: [{ name: 'Boti Falls' }], dropped: 1 })
    expect(read(`${lead()}\n${lead({ LEAD: 'Auntie Esi\'s Kitchen', KIND: 'food' })}`, 1).leads).toHaveLength(1)
  })
  it('a page needs a public address, a name and enough words', () => {
    const ok = { url: 'https://example.com/register', title: 'Register', words: 'x'.repeat(80) }
    expect(leadPageProblem(ok)).toBeNull()
    for (const url of ['http://localhost/x', 'http://10.0.0.1/', 'ftp://example.com', `https://example.com/${'a'.repeat(300)}`]) expect(leadPageProblem({ ...ok, url }), url).toMatch(/public web address/)
    expect([leadPageProblem({ ...ok, title: ' ' }), leadPageProblem({ ...ok, words: 'x' }), leadPageProblem({ ...ok, words: 'x'.repeat(12_001) })].every(Boolean)).toBe(true)
  })
  it('we have it when a name is the same; one that is only alike is a person\'s to say', () => {
    expect([alreadyHave('BOTI falls', ['Boti Falls']), alreadyHave('Akosombo Kente', ['Akosombo Kente Weavers'])]).toEqual([true, false])
    expect([mostLike('Akosombo Kente', ['Boti Falls', 'Akosombo Kente Weavers'], 70), mostLike('Senchi Beads', ['Senchi Kente'], 70)]).toEqual(['Akosombo Kente Weavers', null])
  })
  it('an entry says whose word the quote is', () => {
    const l = { why: 'W.', quote: 'Q', place: null }
    expect([leadAbout({ ...l, side: 'page' }), leadAbout({ ...l, side: 'desk' })]).toEqual(['W.\nThe page says: "Q"', 'W.\nThe desk quotes the page: "Q"'])
  })
})

describe('what guests look for is a thing on our list, never their words (D500)', () => {
  it.each([['kayaking tour near Akosombo', ['kayaking']], ['canoe', ['kayaking']], ['Quad biking and paintball', ['quad bikes', 'paintball']], ['Ama Mensah birthday', ['other']], ['call 0241234567', ['other']], ['gay friendly bar', ['other']], ['', []], [42, []]])('"%s" is %j', (q, t) => expect(askTopics(q)).toEqual(t))
  it('a wish is read for the list alone, and not where it says no', () => {
    expect(topicsIn('Ama wants to go fishing and see a waterfall; a cot, please')).toEqual(['fishing', 'waterfall'])
    for (const w of ['Kofi is allergic to nuts', 'He is quadriplegic', 'A Harry Potter cake', 'chicken drumsticks', 'horseradish on the side', 'She can\'t swim', 'no fishing please', 'no live music, it is a funeral', 'We don’t like drumming', 'No fishing, hiking or swimming please', 'We don\'t want drumming, karaoke or a bonfire', 'Anything except paintball', 'She dislikes drumming', 'Please skip the museum', 'He is too old for hiking', 'kayaking is out', 'We will all be wearing kente for photos', 'sky diving', 'a diving board', 'Hot cocoa for the kids', 'a carving knife for the cake', 'a motor bike ride']) expect(topicsIn(w), w).toEqual([])
    for (const w of ['learn how to cook banku', 'We want to go fish on the lake', 'I love drums, no beads', 'sip & paint', 'tie & dye', 'We cannot wait to go kayaking', 'Can’t wait to see a waterfall!', 'No smoking please. Fishing at dawn']) expect(topicsIn(w), w).toHaveLength(1)
    expect(new Set(WISH_TOPICS.map(t => t.topic)).size).toBe(WISH_TOPICS.length)
    for (const t of WISH_TOPICS) { expect(t.says.test(t.topic), t.topic).toBe(true); expect(topicsIn(t.topic), t.topic).toEqual([t.topic]); if (t.kind) expect(KINDS).toContain(t.kind) }
  })
  it('a thing is named once enough looked for it or enough wished for it; the two are never added up', () => {
    const none = () => false
    expect(wantedOf([{ topic: 'kayaking', people: 2 }, { topic: 'archery', people: 3 }, { topic: 'other', people: 5 }], [{ topic: 'kayaking', people: 1 }, { topic: 'archery', people: 1 }, { topic: 'fishing', people: 4 }], 3, none))
      .toEqual({ wanted: [{ topic: 'fishing', asks: 0, wishes: 4 }, { topic: 'archery', asks: 3, wishes: 0 }], fewer: 1, other: 5 })
    expect(wantedOf([{ topic: 'kayaking', people: 1 }, { topic: 'fishing', people: 9 }], [], 3, () => true)).toEqual({ wanted: [], fewer: 0, other: 0 })
    expect(wantedWhy({ topic: 'x', asks: 3, wishes: 4 })).toBe('3 guests looked for it and found nothing, and 4 guests wished for it when they booked.')
    expect(interestWhy('Honeymoon', 4)).toBe('4 guests asked to be told when Honeymoon opens. It needs things to do.')
  })
  it('what is on sale answers it however it is called', () => {
    expect([answeredBy('kayaking', [{ name: 'Canoe on the lake' }]), answeredBy('quad bikes', [{ name: 'Quad biking' }]), answeredBy('hiking', [{ name: 'Morning hike' }]), answeredBy('beads', [{ name: 'Weaving' }])]).toEqual([true, true, true, false])
    // A description can mention what you only drive past, or can't do
    expect(answeredBy('waterfall', [{ name: 'Lunch on the road', description: 'On the way to Boti waterfall' } as { name: string }])).toBe(false)
  })
  it('a kind is given only when the list says, and we still have it', () => {
    expect([kindOfTopic('kayaking', KINDS), kindOfTopic('yoga', KINDS), kindOfTopic('kayaking', ['craft'])]).toEqual(['water', null, null])
  })
  it('starts off, tells nothing two guests alone wanted, and forgets within the 90 days the notice says', () => {
    const f = (k: string) => ATLAS_DISCOVERY_RULES.fields.find(x => x.key === k) as { min: number, max: number }
    // A month's report is made on the first of the next: its first day has to be there still, and a night missed
    expect([ATLAS_DISCOVERY_RULES.defaults.switch, f('askedBy').min, f('askDays').min, f('askDays').max, f('pageDays').max]).toEqual(['off', 3, 35, 90, 90])
    expect(readFileSync(join(root, 'app/pages/privacy.vue'), 'utf8')).toContain('within 90 days')
    expect(Object.keys(ASK_VIAS)).toEqual(['planner', 'whatsapp'])
  })
})

describe('it only proposes (#1111)', () => {
  const SERVER = 'layers/field/server/utils/atlasDiscovery.ts'
  it('one place makes a lead an entry: a sys-admin\'s yes, and it has no pin, contact or product', () => {
    const t = text(SERVER)
    expect(t.match(/addEntry\(/g)).toHaveLength(1)
    expect(t).toContain('addEntry(by, { source: \'lead\', name: o.name, category: o.category, areaId: o.areaId, about: leadAbout(l), seasonNote: l.season, sourceNote: l.sourceUrl ?? \'What guests asked for\' }, async (tx, entryId) => {')
    expect(files.filter(f => /\bacceptLead\(/.test(text(f))).sort()).toEqual(['layers/field/server/api/admin/atlas-leads/[id]/accept.post.ts', SERVER])
  })
  it('the server opens no address, and the desk is given only tools that read', () => {
    for (const f of [SERVER, 'layers/field/server/utils/atlasAsks.ts', 'layers/field/server/plugins/atlasDiscovery.ts']) expect(text(f), f).not.toMatch(/\bfetch\(|\$fetch|ofetch|playwright/)
    expect(text(SERVER)).toContain('tools: staffReadingTools(\'supply\')')
    expect(text(SERVER)).toContain('outside: [{ what: \'something your colleague pasted\', text: p.words! }]')
  })
  it('what guests looked for never reaches a model: the asks\' file asks none, and the question holds only our kinds', () => {
    expect(text('layers/field/server/utils/atlasAsks.ts')).not.toMatch(/askDesk/)
    expect(text(SERVER)).toContain('history: [{ role: \'user\', text: leadsQuestion(have.kinds, rules.leadsAPage) }]')
  })
  it('its tables are read here alone, and each route asks for a sys-admin first', () => {
    const name = (re: RegExp) => files.filter(f => re.test(text(f))).sort()
    expect(name(/\batlasLead(?:Page|Report)?\b/)).toEqual([SERVER, 'server/database/schema/atlas.ts'])
    expect(name(/\batlasAsk\b/)).toEqual(['layers/field/server/utils/atlasAsks.ts', 'server/database/schema/atlas.ts'])
    const routes = files.filter(f => f.startsWith('layers/field/server/api/admin/atlas-leads/'))
    expect(routes).toHaveLength(7)
    for (const f of routes) expect(text(f), f).toMatch(/defineEventHandler\(async \(event\) => \{\n {2}(?:const me = )?await requireSysAdmin\(event\)\n/)
  })
})
