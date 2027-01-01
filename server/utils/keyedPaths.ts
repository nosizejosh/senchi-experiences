/**
 * Every address that carries a key in its path (#1383): whoever holds one
 * opens what it opens, so the key never reaches the server's log. `*` is the
 * key. A new page or route with a key in its address goes here, or in
 * NOT_KEYS with why: keyed-paths.test.ts walks every page and route and fails
 * one that is in neither. No imports: the middleware, the CSP's lines and the
 * test all read it.
 */
export interface KeyedPath {
  path: string
  /** A page only: why the guest worker may keep it on the phone that opened it, or false when it mustn't (pwa-options.ts) */
  kept?: string | false
  /** Routes written out where the key would be: their names stay in the log */
  not?: string[]
}

export const KEYED_PATHS: KeyedPath[] = [
  // A company's booking link (#585, D256)
  { path: '/c/*', kept: 'the company\'s own link, as any page its phone opened' },
  { path: '/api/company-links/*' },
  // A partner's agreement, to sign and its copy (#1105)
  { path: '/sign/*', kept: false },
  { path: '/sign/copy/*', kept: false },
  { path: '/api/agreement/*' },
  // A gate: to pin one, a guest's own for their driver, and the way to it (#1307, D484)
  { path: '/pin/*', kept: false },
  { path: '/api/gates/pin/*' },
  { path: '/gate/*', kept: 'opened at home, needed at the roadside with no signal (D484)' },
  { path: '/api/gates/private/*' },
  // A gift card's own page (#62)
  { path: '/gift/*', kept: 'the card, to show or print with no signal' },
  { path: '/api/gift/*' },
  // A family member's view of the day (#132, D207): once stopped it says nothing, which a kept copy couldn't
  { path: '/live/*', kept: false },
  { path: '/api/live/*' },
  // A trip opened from its link (#287)
  { path: '/t/*', kept: 'where and when to meet, on the road with no signal' },
  { path: '/api/trips/*' },
  // An album's invite (#133)
  { path: '/m/*', kept: 'an invitation\'s page; joining asks the server' },
  { path: '/api/album-invites/*' },
  // A stay's calendar for a channel (#65, D316)
  { path: '/api/calendar/*' },
  // A shared plan, its album and the guest of honour's link: the code is the link (D160, D180, D208)
  { path: '/g/*', kept: 'the group\'s day, with no signal' },
  { path: '/g/*/memories', kept: 'the album\'s page; its photos ask the server' },
  { path: '/api/groups/*', not: ['codes'] },
  { path: '/api/memories/*' },
  { path: '/s/*', kept: 'the guest of honour\'s day, with no signal' },
  { path: '/api/surprise/*' },
  // A plan's Go hunt is reached by the plan's own code (D383, D386), a public one by a booking's own signed link (D524)
  { path: '/hunt/*', kept: 'the hunt, out walking with a weak signal' },
  { path: '/api/hunts/*' },
  // A team invitation: its id shows who was asked, to anyone who has it
  { path: '/accept-invitation/*', kept: false },
  { path: '/api/org/invitations/*' },
  // Better-Auth's password reset link, under its catch-all route
  { path: '/api/auth/reset-password/*' },
  // A founding guest's offer code: good for one booking (D315)
  { path: '/api/admin/founding-codes/*' }
]

/**
 * Addresses with a key-shaped part that opens nothing by itself, so the log
 * keeps it: it finds the booking. Each excuses the part it names and no other:
 * a key further along the same address is masked or listed for itself.
 */
export const NOT_KEYS: Array<{ start: string, why: string }> = [
  { start: '/booking/[code]', why: 'a booking\'s code is its reference; the page needs the signed token in the query. With the phone\'s last four digits it opens that stay\'s orders, at 10 tries an hour (D309)' },
  { start: '/api/bookings/[code]', why: 'a booking\'s code; every route needs its token, or a team\'s sign-in' },
  { start: '/api/hunt-tickets/[code]', why: 'a booking\'s code; the card on its page needs the token' },
  { start: '/api/v1/bookings/[code]', why: 'a booking\'s code; needs the token in the query' },
  { start: '/around/[code]', why: 'a booking\'s code; needs the token in the query' },
  { start: '/pickup/[code]', why: 'a booking\'s code; needs the token in the query' },
  { start: '/admin/*/bookings/[code]', why: 'back office, signed in' },
  { start: '/api/host/*/bookings/[code]', why: 'a host\'s team, signed in' },
  { start: '/api/trip-days/bookings/[code]', why: 'on duty, signed in' },
  { start: '/api/organiser/trips/[code]', why: 'the organiser, signed in' },
  { start: '/api/admin/pipeline/*/quotes/[code]', why: 'a sys-admin, signed in' },
  { start: '/api/admin/atlas/categories/[key]', why: 'a kind\'s name in the atlas, not a key' },
  { start: '/in/[code]', why: 'the code on a flat\'s own card: it names the flat and its host; ordering needs the booking' },
  { start: '/api/in-stay/[code]', why: 'the same card\'s code; ordering needs the phone\'s pass' }
]

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Longest first, so /sign/copy/<key> isn't read as /sign/<key> */
const MASKS = [...KEYED_PATHS]
  .map(k => ({ parts: k.path.split('*')[0]!.split('/').filter(Boolean), not: k.not }))
  .sort((a, b) => b.parts.join('/').length - a.parts.join('/').length)
  // As the router reads it: any case, a slash doubled, a language first; and a request line may name the whole address
  .map(({ parts, not }) => new RegExp(`^((?:https?://[^/]+)?/+(?:(?:fr|es)/+)?${parts.map(literal).join('/+')}/+)${not ? `(?!(?:${not.map(literal).join('|')})(?:[/.?]|$))` : ''}([^/]+)`, 'i'))

const maskOf = (path: string) => MASKS.find(re => re.test(path))

/** The path with its key written as …; any other path as it is */
export function maskPath(path: string): string {
  const mask = maskOf(path)
  return mask ? path.replace(mask, '$1…') : path
}

/**
 * The server's own line for a request that failed, `[request error] … <address>`
 * and the error under it: the whole address, query and all, and words that can
 * say the key again (a database query's values). Written with neither. Any
 * other text as it is (server/plugins/log-keys.ts).
 */
export function maskRequestError(text: string): string {
  const address = /^\[request error\][^\n]*? (https?:\/\/\S+)/.exec(text)?.[1]
  if (!address) return text
  const url = URL.canParse(address) ? new URL(address) : null
  if (!url) return text.replace(address, '…')
  const mask = maskOf(url.pathname)
  const keys = [mask ? mask.exec(url.pathname)![2]! : '', ...url.searchParams.values()]
  let out = text.replace(address, `${url.origin}${maskPath(url.pathname)}`)
  // A short value is a page number or a language, and would blank half the trace
  for (const key of keys) if (key.length >= 6) out = out.split(key).join('…')
  return out
}

/** A request whose line in the access log would say what we promised not to note: that a clip was shared now (#1337, D526). One that failed is logged as any other */
export const leftOutOfLog = (path: string, status: number): boolean => status === 204 && /^\/api\/hunts\/[^/]+\/clip\/?$/.test(path)
