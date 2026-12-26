import { sql } from 'drizzle-orm'
import { GUEST_BOOKED, type Guest } from '../../shared/utils/guests'

export const PAGE = 25
const ASKED = ['requested', 'quoted', 'awaiting_payment']
const list = (xs: readonly string[]) => sql.join(xs.map(x => sql`${x}`), sql`, `)

/**
 * The host's guests grouped in SQL (#424, D139), searched and paged. The same
 * rules as `guestsFrom` and `guestMatches` in shared/utils/guests.ts, which
 * stay as the written-out reference the unit tests hold (D128):
 * - one guest per phone as stored (+ and digits, at least 8), else per email in
 *   small letters; a booking with neither is left out, and so are expired holds;
 * - an email-only booking joins the phone guest whose bookings carry that email
 *   (several: the one with the latest booking, then the lowest key);
 * - the name is the latest booking's, the phone and email the latest that has one.
 * Uses booking(organization_id) and payment_refund(booking_id) (migration 0042).
 */
export function guestsQuery(organizationId: string, opts: { q?: string, page?: number }, today: string) {
  const q = (opts.q ?? '').trim().toLowerCase().slice(0, 80)
  const page = Math.max(1, Math.min(400, opts.page ?? 1))
  return sql`
    with b as (
      select b.id, b.status, b.on_date, b.created_at, b.contact_name, b.contact_phone, b.contact_email, b.total_pesewas,
        regexp_replace(coalesce(b.contact_phone, ''), '[^\\d+]', '', 'g') as ph,
        lower(regexp_replace(coalesce(b.contact_email, ''), '^\\s+|\\s+$', '', 'g')) as em,
        -- Paid in, less refunds out (the bookings list also counts a company's bank transfers, and on credit takes off refunds on their way)
        (coalesce((select sum(p.amount_pesewas) from payment p where p.booking_id = b.id and p.status = 'success' and p.refund_held_at is null), 0)
          - coalesce((select sum(r.amount_pesewas) from payment_refund r where r.booking_id = b.id and r.status = 'processed'), 0)) as net
      from booking b
      where b.organization_id = ${organizationId} and b.status <> 'expired'
    ),
    keyed as (
      select b.*,
        case when length(regexp_replace(ph, '\\D', '', 'g')) >= 8 then 'p:' || ph
             when em like '%@%' then 'e:' || em end as k
      from b
    ),
    phone_by_email as (
      select em, (array_agg(k order by created_at desc, k))[1] as pk
      from keyed where k like 'p:%' and em <> '' group by em
    ),
    joined as (
      select keyed.*, coalesce(case when k like 'e:%' then (select pk from phone_by_email pe where pe.em = substr(keyed.k, 3)) end, k) as gk
      from keyed where k is not null
    ),
    guests as (
      select gk as key,
        (array_agg(contact_name order by created_at desc, id))[1] as name,
        (array_agg(contact_phone order by created_at desc, id) filter (where coalesce(contact_phone, '') <> ''))[1] as phone,
        (array_agg(contact_email order by created_at desc, id) filter (where coalesce(contact_email, '') <> ''))[1] as email,
        count(*)::int as bookings,
        count(*) filter (where status in (${list(GUEST_BOOKED)}))::int as booked,
        coalesce(sum(total_pesewas) filter (where status in (${list(GUEST_BOOKED)})), 0)::float8 as booked_pesewas,
        sum(net)::float8 as paid_pesewas,
        to_char(min(on_date) filter (where on_date >= ${today}::date and status in (${list(GUEST_BOOKED)})), 'YYYY-MM-DD') as next_trip,
        to_char(max(on_date) filter (where on_date < ${today}::date and status in (${list(GUEST_BOOKED)})), 'YYYY-MM-DD') as last_trip,
        to_char(min(on_date) filter (where on_date >= ${today}::date and status in (${list(ASKED)})), 'YYYY-MM-DD') as next_asked,
        to_char(max(created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as last_booked_at,
        -- The search: any name or email they used (the route drops these), or a phone's digits
        bool_or(strpos(lower(btrim(contact_name)), ${q}) > 0 or strpos(em, ${q}) > 0) as seen_match
      from joined group by gk
    ),
    found as (
      select guests.*, count(*) over () as total from guests
      where ${q} = ''
        or seen_match
        or strpos(lower(coalesce(name, '')), ${q}) > 0
        or strpos(lower(coalesce(email, '')), ${q}) > 0
        or (length(regexp_replace(regexp_replace(${q}, '\\D', '', 'g'), '^0', '')) >= 6
            and strpos(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), regexp_replace(regexp_replace(${q}, '\\D', '', 'g'), '^0', '')) > 0)
    )
    select key, name, phone, email, bookings, booked, booked_pesewas, paid_pesewas, next_trip, last_trip, next_asked, last_booked_at, total
    from found order by last_booked_at desc, key collate "C" limit ${PAGE} offset ${(page - 1) * PAGE}`
}

/** What the page shows, from one row of the query. Money is whole pesewas. */
export function guestFromRow(r: Record<string, unknown>): Guest {
  const hasNext = r.next_trip != null
  return {
    key: String(r.key),
    name: String(r.name ?? ''),
    phone: (r.phone as string | null) ?? null,
    email: (r.email as string | null) ?? null,
    bookings: Number(r.bookings),
    booked: Number(r.booked),
    bookedPesewas: Number(r.booked_pesewas),
    paidPesewas: Number(r.paid_pesewas),
    nextTrip: (r.next_trip as string | null) ?? null,
    lastTrip: (r.last_trip as string | null) ?? null,
    nextAsked: hasNext ? null : (r.next_asked as string | null) ?? null,
    lastBookedAt: String(r.last_booked_at)
  }
}
