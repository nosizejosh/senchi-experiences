/**
 * Answering what guests write about a trip, and offering a good one Google
 * (#1098, D492). Pure and unit-tested (tests/unit/booking/review-reply.test.ts);
 * the server side is `server/utils/reviewReply*.ts`. docs/code/87-review-replies.md
 *
 * - A draft is our own words, chosen by the stars, or the Growth desk's when a
 *   setting says so (#1361, D541, `reviewReplyDesk.ts`).
 * - A person says yes, copies it and sends it. The app sends nothing, posts
 *   nothing anywhere, and never touches a rating.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface ReviewReplyRules {
  [k: string]: number | string
  replies: 'on' | 'off'
  google: 'on' | 'off'
  googleFrom: number
  /** Who writes the first draft: our own words by the stars, or the Growth desk from what they wrote */
  writer: 'ours' | 'desk'
}
export const REVIEW_REPLY_RULES: RuleGroup<ReviewReplyRules> = {
  key: 'review-replies',
  title: 'Answering ratings, and Google reviews',
  inSentence: 'answering ratings and Google reviews',
  intro: 'When a guest writes about their trip, a reply is drafted for a person to approve, copy and send. After a good rating, the booking page can offer a link to review the host on Google. How soon a guest is answered is rule R29, in System → Rules.',
  applies: 'Replies are drafted for what guests write from now on. The Google link shows, or stops showing, at once.',
  appliesTo: 'Replies are drafted for what guests write from now on. The Google link shows, or stops showing, at once.',
  reviewNote: 'Google doesn\'t allow a business to ask only its happy guests for a review. To keep to its rules, set the stars to 1 before you switch the Google link on: then everyone who rates is offered it.',
  fields: [
    { key: 'replies', kind: 'choice', label: 'Draft a reply to what guests write', help: 'It waits in System → Approvals. Nothing is sent by the app.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'google', kind: 'choice', label: 'Offer a Google review after a rating', help: 'Only for a host that has given its Google link, in its Settings → Booking rules.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'googleFrom', kind: 'number', label: 'Offer it when every stop they rated has at least (stars)', help: 'At 1, everyone who rates is offered it, which is what Google asks of a business.', unit: 'count', min: 1, max: 5 },
    { key: 'writer', kind: 'choice', label: 'Who writes the first draft', help: 'The Growth desk (AI) answers what they said. It needs to be on, in System → AI desks; when it can\'t, our own words are used. A person approves and sends either.', options: [{ value: 'ours', label: 'Our own words, by the stars' }, { value: 'desk', label: 'The Growth desk (AI), from what they wrote' }] }
  ],
  defaults: { replies: 'off', google: 'off', googleFrom: 4, writer: 'ours' }
}

/* ---------- Google's review page ---------- */

/** Where Google's own "ask for reviews" links and share links live. Nothing else may be offered to a guest as Google's */
const GOOGLE: Array<{ host: RegExp, path: RegExp }> = [
  { host: /^g\.page$/, path: /^\/r\/[\w-]+(\/review)?\/?$/ },
  { host: /^search\.google\.com$/, path: /^\/local\/writereview$/ },
  { host: /^maps\.app\.goo\.gl$/, path: /^\/[\w-]+\/?$/ },
  { host: /^(www\.)?google\.com(\.gh)?$/, path: /^\/maps\/(place|reviews)\/.+/ },
  { host: /^maps\.google\.com$/, path: /^\/(maps\/(place|reviews)\/.+)?$/ }
]
const LINK_LETTERS = 500
/** The host's link as it is kept, or null when it isn't one of Google's */
export function googleLink(raw: string): string | null {
  const t = raw.trim()
  if (!t || t.length > LINK_LETTERS) return null
  let u: URL
  try { u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`) }
  catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  if (!GOOGLE.some(g => g.host.test(u.hostname) && g.path.test(u.pathname))) return null
  if (u.hostname === 'search.google.com' && !u.searchParams.get('placeid')) return null
  if (u.hostname === 'maps.google.com' && u.pathname === '/' && !/^\d+$/.test(u.searchParams.get('cid') ?? '')) return null
  return u.href
}

/** Whether what a booking has rated so far is good enough to offer Google: something is, and nothing under the setting */
export const offersGoogle = (stars: Array<number | null>, r: Pick<ReviewReplyRules, 'google' | 'googleFrom'>): boolean => {
  const given = stars.filter((s): s is number => s != null)
  return r.google === 'on' && given.length > 0 && Math.min(...given) >= r.googleFrom
}

/* ---------- The reply ---------- */

export const REPLY_LETTERS = 1500
export interface RatedStop { name: string, stars: number }
const listed = (names: string[]) => names.length < 2 ? names[0] ?? 'your trip' : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/**
 * The first words of a reply, by the lowest stars in it. They promise nothing,
 * say nothing about a refund, and never ask for another rating: whoever
 * approves it adds what they know. [guest] and [sender] are filled as it is
 * copied, so no name is kept here.
 */
export function draftReply(stops: RatedStop[], brand: string): string {
  // A name's own brackets would read as a gap somebody left to fill
  const what = listed([...new Set(stops.map(s => s.name.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim()))])
  const worst = Math.min(...stops.map(s => s.stars))
  const body = worst >= 4
    ? `Thank you for taking the time to write about ${what}. I've read it with care, and I'm glad you came.`
    : worst === 3
      ? `Thank you for being straight with me about ${what}. I've read what you wrote with care.\n\nWhat is the one thing that would have made it better?`
      : `I'm sorry about ${what}. That isn't the day I wanted for you, and thank you for telling me.\n\nI've read what you wrote, and I'd like to understand what went wrong. Is there a good time to talk?`
  return `Hello [guest],\n\n${body}\n\n[sender], ${brand}`
}

/** Why a reply can't go as it is, or null */
export function replyProblem(text: string): string | null {
  if (!text.trim()) return 'It is empty.'
  if (text.length > REPLY_LETTERS) return `It is over ${REPLY_LETTERS.toLocaleString('en-GB')} letters.`
  const mark = [...text.matchAll(/\[[^\]\n]{0,60}\]/g)].map(m => m[0]).find(m => m !== '[guest]' && m !== '[sender]')
  if (mark) return `${mark} is still in it. Put the words there, or take it out.`
  return null
}
/** The names, put in only as somebody copies it. A booking under a first name alone, or none, reads well too */
export const fillReply = (text: string, n: { guest: string | null, sender: string | null }) => text
  .replaceAll('[guest]', n.guest?.trim().split(/\s+/)[0] || 'there')
  .replaceAll('[sender]', n.sender?.trim() || 'Yours')

/** Whether a reply is still about what waits, stars and all: a 5 changed to a 1 needs other words */
export const stillAbout = (covers: Array<{ rating: string, at: string, stars: number }>, now: Array<{ ratingId: string, at: string, stars: number }>) =>
  covers.length === now.length && now.every(n => covers.some(c => c.rating === n.ratingId && c.at === n.at && c.stars === n.stars))

export type ReviewReplyStatus = 'written' | 'ready' | 'sent' | 'dropped'
/** Where a reply is, as people read it: its own status, and its approval's */
export type ReplyState = 'waiting' | 'declined' | 'to_ask' | 'ready' | 'sent'
export function replyState(r: { status: ReviewReplyStatus, approval: string | null }): ReplyState | null {
  if (r.status === 'dropped') return null
  if (r.status !== 'written') return r.status
  return r.approval === 'waiting' || r.approval === 'doing' ? 'waiting' : r.approval === 'declined' ? 'declined' : 'to_ask'
}
