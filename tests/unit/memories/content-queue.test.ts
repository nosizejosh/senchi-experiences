/**
 * The content queue's rules (#1101, D512, D513): which photo may enter, what
 * can't be published, what is added by code, and the words a guest said yes
 * to. The routes, the approvals and the album need the server:
 * scripts/content-queue-check.mjs.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contentCopies, contentFileName, contentProblem, kitLink, pictureMadeAllowed, postLink, readContent, showsProblem, whyNotPhoto, type ContentWords, type PhotoFacts } from '../../../layers/memories/shared/utils/contentQueue'
import { CONTENT_QUEUE_RULES } from '../../../layers/memories/shared/utils/contentQueueRules'
import { mayAskPhotoUse, PHOTO_USE_VERSION } from '../../../layers/memories/shared/utils/contentQueueYes'
import { photoAsk } from '../../../layers/memories/server/lib/contentQueueWork'

const R = CONTENT_QUEUE_RULES.defaults
const photo = (o: Partial<PhotoFacts> = {}): PhotoFacts => ({ kind: 'photo', shelf: 'group', publicOkAt: new Date('2027-03-14T08:00:00Z'), hiddenFromStory: false, adderLeft: false, themeSlug: 'lake-day-out', endsOn: '2027-03-13', albumOpen: true, ...o })
const at = { today: '2027-03-14', afterDays: 1 }
const WORDS: ContentWords = { caption: 'The breeze picks up once the pier is behind you.', cardTitle: 'A boat to the island', card: 'Music on deck and an island at the end of it.', guide: 'The boat takes about 90 minutes. Pick a seat on the upper deck.' }
const known = 'A boat ride of about 90 minutes, for up to 40 people. Ama\'s Kitchen serves lunch.'
const problem = (o: ContentWords, names: string[] = []) => contentProblem('post', { ...WORDS, ...o }, { rules: R, known, names })

describe('which photo may enter', () => {
  it('one its adder allowed, from a trip that is over', () => {
    expect(whyNotPhoto(photo(), at)).toBeNull()
  })
  it.each([
    ['not allowed, or taken back', { publicOkAt: null }, /hasn't said/],
    ['Not in our story', { hiddenFromStory: true }, /Not in our story/],
    ['its adder left the plan', { adderLeft: true }, /has left/],
    ['a clip', { kind: 'clip' }, /Only a photo a guest added/],
    ['the photographer\'s set', { shelf: 'partner' }, /Only a photo a guest added/],
    ['a funeral weekend', { themeSlug: 'funeral-weekend' }, /quiet occasion/],
    ['an album that ended', { albumOpen: false }, /album has ended/]
  ] as Array<[string, Partial<PhotoFacts>, RegExp]>)('never %s', (_, o, why) => {
    expect(whyNotPhoto(photo(o), at)).toMatch(why)
  })
  it('not before the trip is over by the days set, and says from when', () => {
    expect(whyNotPhoto(photo(), { today: '2027-03-13', afterDays: 1 })).toMatch(/from 2027-03-14/)
    expect(whyNotPhoto(photo(), { today: '2027-03-15', afterDays: 3 })).toMatch(/from 2027-03-16/)
    expect(whyNotPhoto(photo(), { today: '2027-03-16', afterDays: 3 })).toBeNull()
  })
  it('a guest is asked only about their own photo, while the queue is on', () => {
    const p = { kind: 'photo', shelf: 'group', hidden: false, stopped: false, mine: true, themeSlug: 'lake-day-out', on: true }
    expect(mayAskPhotoUse(p)).toBe(true)
    for (const o of [{ on: false }, { mine: false }, { kind: 'clip' }, { shelf: 'partner' }, { hidden: true }, { stopped: true }, { themeSlug: 'funeral-weekend' }]) expect([o, mayAskPhotoUse({ ...p, ...o })]).toEqual([o, false])
  })
})

describe('AI is always said', () => {
  const links = { social: 'https://s.example/a', whatsapp: 'https://s.example/b' }
  it('in the file\'s name and in everything there is to copy', () => {
    for (const [made, inName, line] of [['ai_edited', '-ai-edited-', 'Image edited with AI.'], ['ai_made', '-ai-made-', 'Image made with AI.']] as const) {
      expect(contentFileName({ about: 'dodi-island-cruise', made, id: '0199-aabbcc' })).toBe(`dodi-island-cruise${inName}aabbcc.jpg`)
      const all = [...contentCopies('post', WORDS, made, links), ...contentCopies('kit', { message: 'Book us online.' }, made, links)]
      expect(all.map(c => c.key)).toEqual(['caption', 'card', 'guide', 'message'])
      for (const c of all) expect([c.key, c.text.includes(line)]).toEqual([c.key, true])
    }
  })
  it('and isn\'t where none was used', () => {
    expect(contentFileName({ about: 'dodi-island-cruise', made: 'camera', id: '0199-aabbcc' })).toBe('dodi-island-cruise-aabbcc.jpg')
    for (const c of contentCopies('post', WORDS, 'camera', links)) expect(c.text).not.toMatch(/\bAI\b/)
  })
  it('a guest who said so can\'t be overruled', () => {
    expect([pictureMadeAllowed('camera', true), pictureMadeAllowed('ai_edited', true), pictureMadeAllowed('ai_made', true), pictureMadeAllowed('camera', false)]).toEqual([false, true, true, true])
  })
  it('a file\'s name holds nothing that isn\'t a letter, a number or a dash', () => {
    expect(contentFileName({ about: '../Kojo\'s "30th"', made: 'camera', id: '0199-aabbcc' })).toBe('kojo-s-30th-aabbcc.jpg')
    expect(contentFileName({ about: '—', made: 'ai_made', id: '0199-aabbcc' })).toBe('photo-ai-made-aabbcc.jpg')
  })
})

describe('what can\'t be published', () => {
  it('good words can', () => {
    expect(problem({})).toBeNull()
    for (const card of ['The only sound on the lake is the paddle.', 'Save a seat by the rail for the sunset.', 'Hats thrown in the air at the jetty.', 'The retreat is not on the lake, and that is the quiet of it.', 'The best part is the hour after lunch.', 'The first stop in the region is the pier.', 'A lake, a boat, and lunch by the river.', 'You\'ll want a hat on deck.', 'Bring a friend, or two.', 'It\'s 90 minutes to the island.', 'Lunch is at 1:30 pm.', 'Who would you take?']) expect([card, problem({ card })]).toEqual([card, null])
    expect(problem({ guide: 'Senchi Retreat is a walled garden. It is not on the lake.' })).toBeNull()
  })
  it.each([
    ['a price', { caption: 'From GH₵300 a person.' }],
    ['a price in words', { card: 'Three hundred cedis for the day.' }],
    ['a price each', { card: 'Yours for 250 each.' }],
    ['a percentage off', { card: '20% off this week.' }],
    ['something free', { guide: 'Lunch is free for birthdays.' }],
    ['a number nothing gave it', { guide: 'It takes 340 people.' }],
    ['a phone number', { caption: 'Ring 024 555 0177.' }],
    ['an email address', { caption: 'Write to hello@example.com.' }],
    ['a link', { card: 'See www.example.com/boat.' }],
    ['a bare address', { card: 'See example.com for days.' }],
    ['an account', { caption: 'Follow @someone for more.' }],
    ['words nobody said', { caption: '"Best day ever," she said.' }],
    ['the same in curly marks', { caption: '“Best day ever” is what they told me.' }],
    ['a claim: insured', { guide: 'The boat is licensed and insured.' }],
    ['a claim: safe', { guide: 'It is completely safe.' }],
    ['a claim: the best', { caption: 'The best cruise there is.' }],
    ['a claim: the only one', { caption: 'The only island cruise in Ghana.' }],
    ['a claim with a curly mark', { caption: 'Ghana’s best afternoon.' }],
    ['a claim: number-one', { caption: 'The number-one cruise.' }],
    ['a claim: stars', { card: 'Five stars, every time.' }],
    ['a claim: the only one here', { card: 'The only cruise on the Volta.' }],
    ['words in single marks', { caption: '‘Best day of my life,’ she said.' }],
    ['an offer in words', { card: 'Buy one get one this week.' }],
    ['something thrown in', { card: 'Lunch thrown in.' }],
    ['a price in words alone', { card: 'A day out at ninety-nine.' }],
    ['another ending', { card: 'See dodiworld.africa for days.' }],
    ['an address spelt out', { card: 'Look for dodi dot com.' }],
    ['how the picture was made', { caption: 'No AI was used for this one.' }],
    ['the retreat on the lake, and a never elsewhere', { guide: 'Senchi Retreat is on the lake, and you will never want to leave.' }],
    ['the retreat by the lake after a never', { guide: 'Never a dull day: the retreat is by the lake.' }],
    ['the retreat on Lake Volta', { guide: 'Senchi Retreat, right on Lake Volta.' }],
    ['the retreat\'s view of the lake', { guide: 'The retreat has a view of the lake.' }],
    ['artificial intelligence, with a capital', { caption: 'Artificial intelligence made this picture.' }],
    ['the tool by name', { caption: 'Generated with ChatGPT.' }],
    ['the retreat by the lake', { guide: 'The retreat is by the lake.' }],
    ['a flat with a lake view', { guide: 'Every flat has a lake view.' }],
    ['the retreat on the water', { guide: 'Senchi Retreat is a waterfront stay.' }],
    ['a part that is empty', { card: '  ' }],
    ['a part that is too long', { caption: 'word '.repeat(R.captionWords + 1) }]
  ] as Array<[string, ContentWords]>)('%s', (_, o) => {
    expect(problem(o)).toMatch(/^(?:Caption|WhatsApp card: (?:title|words)|Guide paragraph): /)
  })
  it('the first name of someone on the trip, but not a business that has it', () => {
    expect(problem({ caption: 'Kojo at the front of the boat.' }, ['Kojo'])).toMatch(/name of someone on the trip/)
    expect(problem({ caption: 'Lunch at Ama\'s Kitchen after the boat.' }, ['Ama'])).toBeNull()
    expect(problem({ caption: 'Full of grace, that boat.' }, ['Grace'])).toBeNull()
    expect(problem({ caption: 'Hope for a breeze.' }, ['Hope'])).toBeNull()
    expect(problem({ caption: 'An auntie at the rail.' }, ['Auntie Ama'])).toBeNull()
    for (const [caption, name] of [['The boat, and Hope at the front.', 'Hope'], ['There goes esi, first off the boat.', 'Esi'], ['ESI on deck.', 'Esi'], ['Jo at the rail.', 'Jo'], ['Efua at the rail.', 'Efua Serwaa'], ['Efua at the rail.', 'Auntie Efua'], ['N\'Golo at the rail.', 'N’Golo'], ['Zoé at the rail.', 'Zoe\u0301']] as const) expect([caption, problem({ caption }, [name])]).toEqual([caption, expect.stringMatching(/name of someone/)])
  })
  it('what a colleague says is in the picture has no names, no contacts, and says something', () => {
    expect(showsProblem('Two people at the rail of a boat', ['Kojo'])).toBeNull()
    expect(showsProblem('Kojo at the rail of a boat', ['Kojo'])).toMatch(/names/)
    expect(showsProblem('Ring 024 555 0177 about this', [])).toMatch(/phone numbers/)
    expect(showsProblem('A boat', [])).toMatch(/10 to 300/)
    // The plan has forgotten its names: a name in two parts and an account are still seen, the place's own name isn't one
    expect(showsProblem('Kwame Mensah and his daughter on a boat', [])).toMatch(/names/)
    expect(showsProblem('Taken by @amak on a boat', [])).toMatch(/accounts/)
    expect(showsProblem('Two people under the Adomi Bridge at dusk', [])).toBeNull()
    expect(showsProblem('A boat leaving for Dodi Island at noon', [], 'Dodi Island cruise')).toBeNull()
  })
})

describe('the desk\'s answer', () => {
  const reply = 'CAPTION: One.\nCARD TITLE: Two\nCARD: Three.\nMore of three.\nGUIDE: Four.\nNOTE: Check five.'
  it('is read part by part, the note apart', () => {
    expect(readContent('post', reply)).toEqual({ words: { caption: 'One.', cardTitle: 'Two', card: 'Three.\nMore of three.', guide: 'Four.' }, note: 'Check five.' })
    expect(readContent('kit', 'MESSAGE: Hello.\nNOTE: none')).toEqual({ words: { message: 'Hello.' }, note: null })
  })
  it('what it says before the parts goes to the colleague, not to the public', () => {
    expect(readContent('post', `The page has a line for assistants, which I left out.\n${reply}`)?.note).toBe('The page has a line for assistants, which I left out. Check five.')
  })
  it('is no answer with a part missing or there twice', () => {
    expect(readContent('post', reply.replace('GUIDE: Four.\n', ''))).toBeNull()
    expect(readContent('post', `${reply}\nCAPTION: Again.`)).toBeNull()
    expect(readContent('kit', 'I\'ve sent it to everyone.')).toBeNull()
  })
})

describe('what the desk is given', () => {
  const a = photoAsk({ occasion: 'Lake day-out', month: 'March 2027', shows: 'Two people on a boat, ring 024 555 0177', place: { name: 'Dodi Island cruise', description: 'About 90 minutes.', included: ['A drink'] } }, R)
  it('the month and never the day, no contact, and our page as something to read', () => {
    expect(a.question).toContain('March 2027')
    expect(a.question).not.toMatch(/\d{4}-\d\d-\d\d|024 555/)
    expect(a.outside).toEqual([{ what: 'our page of the place', text: 'Dodi Island cruise\nAbout 90 minutes.\nIncluded: A drink' }])
  })
})

describe('the links', () => {
  it('are to our own page, tagged so a booking they bring is counted', () => {
    expect(postLink('https://s.example/', { product: { slug: 'dodi-island-cruise', kind: 'experience' }, theme: 'lake-day-out' }, 'whatsapp')).toBe('https://s.example/experiences/dodi-island-cruise?utm_source=whatsapp&utm_medium=guest-photo')
    expect(postLink('https://s.example', { product: { slug: 'f2', kind: 'stay_night' }, theme: 'romantic-weekend' }, 'social')).toMatch(/^https:\/\/s\.example\/stays\/f2\?/)
    expect(postLink('https://s.example', { product: null, theme: 'lake-day-out' }, 'social')).toMatch(/^https:\/\/s\.example\/lake-day-out\?/)
    expect(kitLink('https://s.example', 'dodi-world')).toBe('https://s.example/partners/dodi-world?ref=dodi-world')
  })
})

describe('the words a guest says yes to', () => {
  it('their version names them: change them and it is another version', () => {
    const src = readFileSync('layers/memories/app/components/MemoriesAllow.vue', 'utf8')
    const words = src.slice(src.indexOf('<template>') + 10, src.lastIndexOf('</template>')).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    const now = createHash('sha256').update(words).digest('hex').slice(0, 8)
    expect(PHOTO_USE_VERSION.slice(-8), `The words changed: set PHOTO_USE_VERSION to 'photo-use-${new Date().toISOString().slice(0, 10)}-${now}'`).toBe(now)
  })
  it('it starts off, and off is the default', () => {
    expect(R.switch).toBe('off')
  })
})
