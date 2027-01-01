/**
 * The trail and Look around stay light and private (D306 to D308): the
 * sensors run only in the view, which loads on a tap; the camera never has
 * sound; nothing here can send a place, a heading or a picture; guest files
 * use no Nuxt UI.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const under = (d: string): string[] => readdirSync(join(root, d)).flatMap(n => statSync(join(root, d, n)).isDirectory() ? under(`${d}/${n}`) : [`${d}/${n}`])
const app = under('layers/trails/app').filter(f => !f.includes('/admin/'))
const guest = [...app, 'layers/catalogue/app/components/LookAround.vue', 'layers/catalogue/app/components/LookAroundViewer.vue', 'layers/catalogue/app/lib/lookGl.ts']
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|^\s*\/\/.*$/gm, '')

describe('nothing before a tap', () => {
  it('the trail page carries neither the view nor the sensors', () => {
    const page = code(read('layers/trails/app/pages/trail/[slug].vue'))
    expect(page).toMatch(/<LazyTrailView v-if="used"/)
    expect(page).not.toMatch(/trailSensors|trailView|trailRecorder|getUserMedia|geolocation/)
    // trailKept is on the page: the view's code inside it is import()ed
    expect(code(read('layers/trails/app/lib/trailKept.ts'))).not.toMatch(/^import [^t].*(TrailView|TrailClip|trailRecorder|trailSensors)/m)
  })
  it('the experience page carries only the cards', () => {
    expect(read('layers/catalogue/app/components/LookAround.vue')).toMatch(/<LazyLookAroundViewer v-if="used"/)
    expect(code(read('layers/catalogue/app/components/LookAround.vue'))).not.toMatch(/lookGl|trailSensors/)
  })
  it('only the sensors file touches the camera, place and compass, and only for the guest view', () => {
    for (const f of guest.filter(f => !f.endsWith('trailSensors.ts'))) expect(code(read(f)), f).not.toMatch(/getUserMedia|navigator\.geolocation|DeviceOrientationEvent|addEventListener\('deviceorientation/)
  })
})

describe('nothing leaves the phone', () => {
  it('the camera is opened without sound', () => {
    const s = code(read('layers/trails/app/lib/trailSensors.ts'))
    expect(s.match(/getUserMedia\(\{/g)).toHaveLength(1)
    expect(s).toMatch(/getUserMedia\(\{ audio: false,/)
  })
  it('no guest file here posts anything; the clip goes only through the album\'s own queue, on a tap', () => {
    // A hunt (#934) does send: a team, a yes, a word. What, is the next test's
    for (const f of guest.filter(f => !/useHunt(Ticket)?\.ts$/.test(f))) expect(code(read(f)), f).not.toMatch(/\$fetch|\bfetch\(|sendBeacon|XMLHttpRequest|WebSocket|method: '(POST|PUT)'/)
    const clip = code(read('layers/trails/app/components/TrailClip.vue'))
    expect(clip).toMatch(/@click="addToAlbum\(\)"/)
    // Its definition, the button, and a button for each trip: never called by itself
    expect(clip.match(/addToAlbum/g)).toHaveLength(3)
  })
  it('a hunt sends what its player typed or tapped, to its own route, and never where the phone is (#934, D386)', () => {
    const s = code(read('layers/trails/app/composables/useHunt.ts'))
    expect(s.match(/\$fetch[^(]*\(`([^`]+)`/g)?.map(m => m.split('`')[1])).toEqual(['/api/hunts/${code}', '/api/hunts/${code}/act', '/api/hunts/${code}/join', '/api/hunts/${code}/clip'])
    expect(s).not.toMatch(/geolocation|coords|\blat\b|\blng\b|trailSensors/)
    const route = code(read('layers/trails/server/api/hunts/[code]/act.post.ts'))
    expect(route.match(/z\.literal\('(\w+)'\)/g)).toHaveLength(5)
    expect(route.match(/\.strict\(\)/g)).toHaveLength(5)
    expect(route).not.toMatch(/\blat\b|\blng\b|coords/)
  })
  it('a ticket holder sends a first name and a yes, and nothing that finds them (#1336, D524)', () => {
    const join = code(read('layers/trails/server/api/hunts/[code]/join.post.ts'))
    expect(join).toContain('z.object({ name: z.string().max(80), adult: z.string().max(40), as: z.string().uuid().optional() }).strict()')
    const ticket = code(read('layers/trails/app/composables/useHuntTicket.ts'))
    expect(ticket.match(/body: [^)]+/g)).toEqual(['body: { token } ', 'body: request '].map(b => expect.stringContaining(b.trim())))
    for (const s of [join, ticket]) expect(s).not.toMatch(/phone|email|geolocation|coords|\blat\b|\blng\b/)
  })
  it('a clip shared in a hunt is a number, and nothing of the clip or of who (#1337, D526)', () => {
    expect(code(read('layers/trails/app/composables/useHunt.ts'))).toContain('$fetch(`/api/hunts/${code}/clip`, { method: \'POST\', headers: headers() })')
    const route = code(read('layers/trails/server/api/hunts/[code]/clip.post.ts'))
    expect(route).not.toMatch(/readBody|readRaw|readMultipart|readForm|getQuery|console|trace\(/)
    expect(route).toContain('await countClip(r.hunt)')
    const data = code(read('layers/trails/server/utils/huntData.ts'))
    const count = data.slice(data.indexOf('export async function countClip('), data.indexOf('export async function huntAct('))
    expect(count).toMatch(/countClip\(h: HuntRow\)/)
    // The row's own time is kept: `$onUpdate` would write when
    expect(count).toContain('.set({ clipsShared: sql`coalesce(${hunt.clipsShared}, 0) + 1`, updatedAt: sql`${hunt.updatedAt}` })')
    expect(count).not.toMatch(/version|trace\(|new Date|console/)
    // The camera in a hunt is the trail's: opened by a tap, off when it closes or is hidden, and it sends nothing itself
    const film = code(read('layers/trails/app/components/HuntFilm.vue'))
    expect(film).toMatch(/onBeforeUnmount\(\(\) => \{\s*off\(\)/)
    expect(film).toMatch(/visibilityState !== 'hidden'\)/)
    expect(code(read('layers/trails/app/pages/hunt/[code].vue'))).toMatch(/<LazyHuntFilm v-if="filming"/)
  })
  it('the guest route takes a slug and nothing else', () => {
    const r = code(read('layers/trails/server/api/trails/[slug].get.ts'))
    expect(r).not.toMatch(/readBody|\blat\b|\blng\b|getQuery/)
  })
  it('what a phone remembers is ids alone', () => {
    expect(code(read('layers/trails/app/lib/trailKept.ts'))).toMatch(/JSON\.stringify\(\[\.\.\.found\]\)/)
  })
})

it('guest files use no Nuxt UI component, toast, vue-i18n or Nuxt UI colours (they would be unstyled)', () => {
  const semantic = /(?<![\w(-])(?:hover:|focus-visible:|focus:)?(?:bg|text|ring|border|outline|divide)-(?:primary|secondary|muted|dimmed|toned|highlighted|elevated|accented|inverted|default)(?:\/\d+)?(?![\w-])/
  for (const f of guest.filter(x => x.endsWith('.vue'))) {
    const s = read(f)
    expect(s, f).not.toMatch(/<U[A-Z][A-Za-z]+|\buseToast\(|\buseI18n\(|\$t\(/)
    expect(s.slice(s.indexOf('<template>')), f).not.toMatch(semantic)
  }
})

it('our own pages may ask for the camera, microphone and place; no page inside ours may (#705)', () => {
  const h = read('server/middleware/0.security-headers.ts').match(/'Permissions-Policy': '([^']+)'/)?.[1]
  expect(h).toBe('camera=(self), microphone=(self), geolocation=(self), payment=()')
})
