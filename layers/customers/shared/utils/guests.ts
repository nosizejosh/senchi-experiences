/**
 * The host's guests (#383, D128), worked out from its bookings: one guest
 * per phone number, or per email for bookings with no phone. Pure, so the
 * server and the tests share it.
 */

/** Statuses where the guest has paid at least the deposit and nothing undid it */
export const GUEST_BOOKED = ['awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed'] as const

/** One guest's key: the phone as stored (+233…), else the email in small letters; null with neither */
export function guestGroupKey(phone: string | null | undefined, email: string | null | undefined): string | null {
  const p = String(phone ?? '').replace(/[^\d+]/g, '')
  // As normalisePhone keeps them: + and 8 to 15 digits
  if (p.replace(/\D/g, '').length >= 8) return `p:${p}`
  const e = String(email ?? '').trim().toLowerCase()
  return e.includes('@') ? `e:${e}` : null
}

export interface GuestBookingRow {
  code: string
  status: string
  onDate: string
  createdAt: string
  contactName: string
  contactPhone: string | null
  contactEmail: string | null
  totalPesewas: number | null
  netPesewas: number
}

export interface Guest {
  /** Stable for the list; not shown */
  key: string
  /** The name on their latest booking */
  name: string
  phone: string | null
  email: string | null
  /** Bookings that weren't holds let go at checkout */
  bookings: number
  /** Of those, paid at least the deposit and not cancelled or refunded */
  booked: number
  /** Booked total and money in (paid less refunds) across all their bookings */
  bookedPesewas: number
  paidPesewas: number
  /** Their next booked trip still to come, and their last one before today */
  nextTrip: string | null
  lastTrip: string | null
  /** With no booked trip ahead: the next day they asked for or are paying for (a request, a quote, a checkout) */
  nextAsked: string | null
  /** When they last booked, ISO */
  lastBookedAt: string
  /** Every name and email on their bookings, in small letters, for the search only; the route drops it */
  seen?: string[]
}

/**
 * Groups bookings into guests. Holds let go at checkout (`expired`) aren't
 * bookings and are left out. The name, phone and email are the latest
 * booking's, falling back to an earlier one's for a field it left blank.
 */
export function guestsFrom(rows: GuestBookingRow[], today: string): Guest[] {
  const byKey = new Map<string, GuestBookingRow[]>()
  for (const r of rows) {
    if (r.status === 'expired') continue
    const k = guestGroupKey(r.contactPhone, r.contactEmail)
    if (!k) continue
    const list = byKey.get(k)
    if (list) list.push(r)
    else byKey.set(k, [r])
  }
  // A booking with only an email joins the phone guest whose bookings carry that email: the same person
  const phoneByEmail = new Map<string, string>()
  for (const [k, list] of byKey) {
    if (!k.startsWith('p:')) continue
    for (const r of list) {
      const e = String(r.contactEmail ?? '').trim().toLowerCase()
      if (e && !phoneByEmail.has(e)) phoneByEmail.set(e, k)
    }
  }
  for (const [k, list] of [...byKey]) {
    const into = k.startsWith('e:') ? phoneByEmail.get(k.slice(2)) : undefined
    if (into) {
      byKey.get(into)!.push(...list)
      byKey.delete(k)
    }
  }
  const booked = new Set<string>(GUEST_BOOKED)
  const asked = new Set(['requested', 'quoted', 'awaiting_payment'])
  const out: Guest[] = []
  for (const [key, list] of byKey) {
    const latest = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    const ahead = list.filter(r => r.onDate >= today && booked.has(r.status)).map(r => r.onDate).sort()
    const askedAhead = list.filter(r => r.onDate >= today && asked.has(r.status)).map(r => r.onDate).sort()
    const before = list.filter(r => r.onDate < today && booked.has(r.status)).map(r => r.onDate).sort()
    out.push({
      key,
      name: latest[0]!.contactName,
      phone: latest.find(r => r.contactPhone)?.contactPhone ?? null,
      email: latest.find(r => r.contactEmail)?.contactEmail ?? null,
      bookings: list.length,
      booked: list.filter(r => booked.has(r.status)).length,
      bookedPesewas: list.filter(r => booked.has(r.status)).reduce((n, r) => n + (r.totalPesewas ?? 0), 0),
      paidPesewas: list.reduce((n, r) => n + r.netPesewas, 0),
      nextTrip: ahead[0] ?? null,
      lastTrip: before.at(-1) ?? null,
      nextAsked: ahead.length ? null : askedAhead[0] ?? null,
      lastBookedAt: latest[0]!.createdAt,
      seen: [...new Set(list.flatMap(r => [r.contactName, r.contactEmail ?? '']).map(x => x.trim().toLowerCase()).filter(Boolean))]
    })
  }
  return out.sort((a, b) => b.lastBookedAt.localeCompare(a.lastBookedAt) || a.key.localeCompare(b.key))
}

/** A search over name, phone and email: a phone typed 024…, 233… or +233… finds +233… */
export function guestMatches(g: Guest, q: string): boolean {
  const s = q.trim().toLowerCase()
  if (!s) return true
  if ([g.name, g.email ?? '', ...(g.seen ?? [])].some(x => x.toLowerCase().includes(s))) return true
  const digits = s.replace(/\D/g, '').replace(/^0/, '')
  return digits.length >= 6 && (g.phone ?? '').replace(/\D/g, '').includes(digits)
}
