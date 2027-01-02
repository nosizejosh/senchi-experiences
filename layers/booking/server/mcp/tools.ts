import { API_V1_VERSION, openApiSpec } from '../../../catalogue/shared/utils/apiV1'
import type { McpToolDef } from './protocol'
import { aheadWords, DEFAULT_BOOKING_WORDS, earliestRule, type BookingWords } from '../../shared/utils/bookingRules'
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'

/**
 * The MCP server's tools (#120, D152): the public API v1 as tools an
 * assistant can call. The arguments are v1's own request shapes, taken from
 * its OpenAPI description, so the two can't drift; the answers are v1's own
 * responses. Pure: what each tool does is in `server/mcp/run.ts`.
 */

/** `name` is the server's id in assistants' settings and stays; `title` is what people read */
export const mcpServerInfo = (brand: Pick<BrandNames, 'name'>) => ({ name: 'senchi-experiences', title: brand.name, version: API_V1_VERSION })

/** What an assistant reads first; `w`: the numbers System → Bookings sets (#657) */
export const mcpInstructions = (brand: Pick<BrandNames, 'name'>, w: Omit<BookingWords, 'termsVersion'> = DEFAULT_BOOKING_WORDS) => [
  `${brand.name} sells arranged days and stays at Senchi in Ghana, a walled garden retreat on the Accra–Akosombo road about 90 minutes from Accra and 15 minutes from the Volta lake: boat cruises, lake days, meals, transfers and stays, with licensed local partners.`,
  'Amounts are in pesewas (GH₵ × 100), in Ghana cedis, guest prices with fees included. Dates are YYYY-MM-DD in Ghana time.',
  `To book for a person: list_occasions (or search_experiences, or search_stays for a place to sleep), then build_quote and show the person the total, the deposit and the cancellation terms; when they want it, hold_and_get_payment_link with their name and a phone number or email. That holds the places for ${w.holdMinutes} minutes.`,
  'Give the person the paymentUrl: they agree to the booking terms and pay on that page themselves, by mobile money or card. Never open it, agree to the terms or pay for them. Keep the code and token to check get_booking_status.',
  'You get no guest data beyond the booking you made.'
].join(' ')

type Schema = Record<string, unknown>

/** A component of v1's OpenAPI description with every $ref written out, and a top-level allOf merged into one object, as MCP clients expect */
export function v1InputSchema(name: string, extra: { properties?: Record<string, Schema>, required?: string[] } = {}): Schema {
  const components = (openApiSpec('', { name: '' }).components as { schemas: Record<string, Schema> }).schemas
  const inline = (s: unknown): unknown => {
    if (Array.isArray(s)) return s.map(inline)
    if (!s || typeof s !== 'object') return s
    const o = s as Schema
    if (typeof o.$ref === 'string') return inline(components[o.$ref.replace('#/components/schemas/', '')])
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, inline(v)]))
  }
  const root = inline(components[name]) as Schema
  const parts = Array.isArray(root.allOf) ? root.allOf as Schema[] : [root]
  const properties: Record<string, Schema> = {}
  const required: string[] = []
  for (const p of parts) {
    Object.assign(properties, p.properties ?? {})
    required.push(...((p.required as string[] | undefined) ?? []))
  }
  Object.assign(properties, extra.properties ?? {})
  required.push(...(extra.required ?? []))
  return { type: 'object', properties, required: [...new Set(required)], additionalProperties: false }
}

/** A list's query parameters from v1's description (#1270), as a tool's arguments */
export function v1QueryArgs(path: '/experiences' | '/stays', names: string[]): Record<string, Schema> {
  const { parameters } = openApiSpec('', { name: '' }).paths[path].get
  return Object.fromEntries(names.map((name) => {
    const p = parameters.find(x => x.name === name)
    if (!p) throw new Error(`v1's ${path} has no ${name}`)
    return [name, { ...p.schema, description: p.description }]
  }))
}

const slug = (what: string) => ({ type: 'string', pattern: '^[a-z0-9-]{2,60}$', description: `The ${what}'s slug` })
const read = { readOnlyHint: true, openWorldHint: false }

/** Every tool, in a fixed order (clients cache the list) */
/** The tools, with the numbers System → Bookings sets (#657) in their descriptions, so assistants read what the server does */
export function mcpTools(w: Omit<BookingWords, 'termsVersion'> = DEFAULT_BOOKING_WORDS): McpToolDef[] {
  return [
    {
      name: 'list_occasions',
      title: 'List occasions',
      description: 'Every occasion we arrange (lake day-out, romantic weekend, team day-out…): its slug, name, whether it is bookable now or coming soon, a tagline and its page. build_quote needs an occasion\'s slug.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: read
    },
    {
      name: 'get_occasion',
      title: 'Get an occasion',
      description: 'One occasion in full: its suggested stops with guest prices, group size, the policy (deposit percent, payment, cancellation and weather terms) and its questions and answers.',
      inputSchema: { type: 'object', properties: { slug: slug('occasion') }, required: ['slug'], additionalProperties: false },
      annotations: read
    },
    {
      name: 'search_experiences',
      title: 'Search experiences',
      description: 'Published experiences, meals, day passes, stays, transfers and add-ons, with guest prices, who runs them, group limits and how they book. Every word of query must appear in the name, description or partner; kind and partner narrow it further; near puts the nearest by road first, each with its travel. With no arguments, lists everything.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', maxLength: 100, description: 'Words to look for, e.g. "boat cruise" or "breakfast"' },
          kind: { type: 'string', enum: ['experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on'] },
          partner: slug('partner'),
          ...v1QueryArgs('/experiences', ['near', 'within_minutes']),
          limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 }
        },
        additionalProperties: false
      },
      annotations: read
    },
    {
      name: 'search_stays',
      title: 'Search stays',
      description: 'Published places to stay the night. With near, nearest first by road, each with its travel (minutes and km, one way, an estimate: say "about"); within_minutes keeps only those that close. The price is the lowest a night: check_availability gives a group\'s price for its dates, how many nights it needs and whether it is free.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', maxLength: 100, description: 'Words to look for, e.g. "garden" or "flat for two"' },
          ...v1QueryArgs('/stays', ['near', 'within_minutes']),
          limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 }
        },
        additionalProperties: false
      },
      annotations: read
    },
    {
      name: 'get_experience',
      title: 'Get an experience',
      description: `One published product in full: what is included and not, the meeting point, the gate (its pin, its photo and a link to send the person, once it is pinned), its schedule (days, start times, closed dates in the next ${w.listDays} days) and what is on file about who runs it (the day our team tried it, and the partner's licences and safety checks in date).`,
      inputSchema: { type: 'object', properties: { slug: slug('experience') }, required: ['slug'], additionalProperties: false },
      annotations: read
    },
    {
      name: 'check_availability',
      title: 'Check availability',
      description: 'For one product, day by day for 1 to 14 days from date: open, on_request (the partner confirms), closed, full or too_short (a stay needing more nights), its start times with room for the group (fullTimes: those without; soldOut: nothing left for anyone) and the group\'s price. Holds nothing.',
      inputSchema: {
        type: 'object',
        properties: {
          product: slug('experience or stay'),
          date: { type: 'string', format: 'date', description: `First day, YYYY-MM-DD, Ghana time; ${earliestRule(w)} to ${aheadWords(w.horizonDays)} ahead` },
          days: { type: 'integer', minimum: 1, maximum: 14, default: 1 },
          guests: { type: 'integer', minimum: 1, maximum: 200, default: 2 },
          nights: { type: 'integer', minimum: 1, maximum: 14, description: 'For a stay' }
        },
        required: ['product', 'date'],
        additionalProperties: false
      },
      annotations: read
    },
    {
      name: 'build_quote',
      title: 'Build a quote',
      description: 'Prices a day (or a trip with nights) like the site\'s planner: the occasion\'s suggested stops, or your own stops. Answers each stop\'s availability and price, the total, the deposit, when the balance is due, the cancellation terms (and any stop\'s own), and needsQuote when the host prices it instead (quoteAboveGuests is the largest group that day\'s host takes without pricing it first). Holds nothing; show the person the total and terms before booking.',
      inputSchema: v1InputSchema('QuoteRequest'),
      annotations: read
    },
    {
      name: 'hold_and_get_payment_link',
      title: 'Hold and get the payment link',
      description: `Books the quoted day for a person. If build_quote said needsQuote, nothing is held: the request goes to the host, who prices it (status requested, held false), and the person is told when the quote is ready. Otherwise it prices the day again, holds the places for ${w.holdMinutes} minutes (held true, holdExpiresAt) and answers with paymentUrl, the page where the person agrees to the terms and pays (mobile money or card). Send them paymentUrl; never open it or agree for them. Keep code and token for get_booking_status. Use one idempotencyKey per booking: repeating it returns the same booking (retried true), a changed request is refused. One person (phone or email) can have at most ${w.holdsPerContact} ${w.holdsPerContact === 1 ? 'booking' : 'bookings'} waiting to be paid for the same stop; one more is refused until one is paid or lets go.`,
      inputSchema: v1InputSchema('BookingRequest', {
        properties: { idempotencyKey: { type: 'string', pattern: '^[A-Za-z0-9_:.-]{8,100}$', description: 'Your own key for this booking, 8 to 100 letters, digits, - _ : or .; the same key returns the same booking' } },
        required: ['idempotencyKey']
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    {
      name: 'get_booking_status',
      title: 'Get a booking\'s status',
      description: 'A booking you made, with the token hold_and_get_payment_link gave: its status (awaiting_payment until the person pays, then confirmed or awaiting_partner…), when the hold runs out, what is paid, whether the person has agreed to the terms, and its stops.',
      inputSchema: {
        type: 'object',
        properties: {
          code: { type: 'string', pattern: '^SNCH-[A-Za-z0-9]{6}$', description: 'The booking code, SNCH-XXXXXX' },
          token: { type: 'string', minLength: 1, maxLength: 400, description: 'The token from hold_and_get_payment_link' }
        },
        required: ['code', 'token'],
        additionalProperties: false
      },
      annotations: read
    }
  ]
}

interface Listed { slug: string, name: string, kind: string, description: string | null, partner: { slug: string, name: string } }

/** search_experiences and search_stays after the kind is chosen, in the order they came (nearest first with `near`): every word of the query in the name, description, partner or kind; then the partner; at most `limit` */
export function searchExperiences<T extends Listed>(all: T[], q: { query?: unknown, partner?: unknown, limit?: unknown }): T[] {
  const words = typeof q.query === 'string' ? q.query.toLowerCase().split(/\s+/).filter(Boolean) : []
  const limit = typeof q.limit === 'number' && Number.isInteger(q.limit) ? Math.min(50, Math.max(1, q.limit)) : 20
  return all.filter((e) => {
    if (typeof q.partner === 'string' && e.partner.slug !== q.partner) return false
    const text = `${e.name} ${e.description ?? ''} ${e.partner.name} ${e.kind.replace('_', ' ')}`.toLowerCase()
    return words.every(w => text.includes(w))
  }).slice(0, limit)
}
