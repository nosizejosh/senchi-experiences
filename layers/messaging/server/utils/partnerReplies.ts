import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { sendWhatsApp, type WhatsAppReply } from '~~/server/utils/whatsapp'
import { answerAsPartner } from '../../../booking/server/utils/partnerPortal'
import { answerChange } from '../../../booking/server/utils/weatherChanges'
import { answerMove } from '../../../booking/server/utils/weatherPlans'
import { BookingError } from '../../../booking/server/utils/submitBooking'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { toPartnerPesewas } from '../../../booking/shared/utils/partnerPortal'
import { shortDay } from '../../../booking/shared/utils/shortDay'
import { MESSAGE_RULES } from '../../shared/utils/messageRules'
import { answerThere, askReason, cantAnswer, changedWords, confirmNo, movedWords, readTap, readWeatherTap, saidNo, saidYes, askStillOpen, type PartnerStopWords, type WeatherTap } from '../../shared/utils/partnerMessages'

/**
 * A partner's tap in WhatsApp (#507, D301). Who may answer: the business
 * number the host keeps for that partner, on a notice Meta signed. What an
 * answer does is `answerAsPartner()`, the same as on their Home: their own
 * stop, after payment, before its deadline; a no with a reason and a second
 * tap, since it cancels and refunds the guest.
 */
type StopNow = PartnerStopWords & { partnerId: string, dueAt: string | null, status: string, bookingStatus: string, phone: string | null }

/** One of these partners' stops, in words; null when it isn't theirs */
async function stopOf(partnerIds: string[], lineId: string): Promise<StopNow | null> {
  if (!partnerIds.length) return null
  const [r] = (await getAdminDB().execute(sql`
    select l.id, l.label, l.on_date::text as on_date, l.start_time, l.units, l.unit_label, l.unit_net_pesewas, l.partner_due_at, l.status,
      b.code, b.status as booking_status, p.id as partner_id, p.slug, pp.whatsapp_contact as phone,
      exists (select 1 from group_plan gp where gp.id = b.group_plan_id and gp.surprise is not null) as surprise
    from booking_line l join booking b on b.id = l.booking_id join organization p on p.id = l.supplier_organization_id
    join partner_profile pp on pp.organization_id = p.id
    where l.id = ${lineId}::uuid and p.is_partner and p.id <> b.organization_id and p.id in (${sql.join(partnerIds.map(i => sql`${i}::uuid`), sql`, `)})`)).rows as Array<Record<string, never>>
  if (!r) return null
  const x = r as unknown as { id: string, label: string, on_date: string, start_time: string | null, units: number | null, unit_label: string | null, unit_net_pesewas: number | null, partner_due_at: string | null, status: string, code: string, booking_status: string, partner_id: string, slug: string, phone: string | null, surprise: boolean }
  return { lineId: x.id, code: x.code, label: x.label, onDate: x.on_date, startTime: x.start_time ?? '', units: x.units, unitLabel: x.unit_label, toPartnerPesewas: toPartnerPesewas(x.units, x.unit_net_pesewas), surprise: x.surprise, slug: x.slug, partnerId: x.partner_id, dueAt: x.partner_due_at, status: x.status, bookingStatus: x.booking_status, phone: x.phone }
}

/** A partner's own page to answer on */
export async function partnerPage(partnerIds: string[]): Promise<string> {
  const base = receiptSettings().base
  const [p] = partnerIds.length ? (await getAdminDB().execute(sql`select slug from organization where id = ${partnerIds[0]}::uuid`)).rows as Array<{ slug: string }> : []
  return p ? `${base}/admin/${p.slug}/partner` : base
}

/**
 * A Yes or No to a weather move or change (#715, D339), answered by the same
 * functions as the partner's Home (`answerMove()`, `answerChange()`), which
 * check it is theirs, still open, before the day and that there is room. A
 * move names when it was asked, so an old message never answers a new ask.
 * A no costs nobody anything, so it needs no second tap.
 */
async function answerWeatherTap(partnerIds: string[], tap: WeatherTap, now: Date): Promise<string> {
  const mine = sql`p.is_partner and p.id <> b.organization_id and p.id in (${sql.join(partnerIds.map(i => sql`${i}::uuid`), sql`, `)})`
  const [x] = (await getAdminDB().execute(tap.kind === 'move'
    ? sql`select p.id, p.slug, pp.whatsapp_contact as phone, b.code, l.label, l.on_date::text as on_date, l.start_time from booking_line l join booking b on b.id = l.booking_id join organization p on p.id = l.supplier_organization_id join partner_profile pp on pp.organization_id = p.id where l.id = ${tap.lineId}::uuid and ${mine}`
    : sql`select p.id, p.slug, pp.whatsapp_contact as phone, b.code, null as label, null as on_date, null as start_time from weather_change c join booking b on b.id = c.booking_id cross join jsonb_array_elements(c.suppliers) s join organization p on p.id = (s->>'organizationId')::uuid join partner_profile pp on pp.organization_id = p.id where c.id = ${tap.changeId}::uuid and p.id = ${tap.partnerId}::uuid and ${mine} limit 1`)).rows as Array<{ id: string, slug: string, phone: string | null, code: string, label: string | null, on_date: string | null, start_time: string | null }>
  if (!x?.phone) {
    const url = await partnerPage(partnerIds)
    const [any] = (await getAdminDB().execute(sql`select whatsapp_contact as phone from partner_profile where organization_id = ${partnerIds[0]}::uuid`)).rows as Array<{ phone: string | null }>
    return any?.phone ? `not theirs; reply ${(await sendWhatsApp(any.phone, answerThere(url), 'Partner reply')).status}` : 'no number to answer on'
  }
  const url = `${receiptSettings().base}/admin/${x.slug}/partner`
  const reply = async (m: WhatsAppReply, note: string) => `${x.code}: ${note}; reply ${(await sendWhatsApp(x.phone!, m, 'Partner reply')).status}`
  if ((await rulesNow(MESSAGE_RULES)).partnerAnswers !== 'buttons') return reply(answerThere(url), 'answers are taken on their page')
  try {
    if (tap.kind === 'move') {
      const r = await answerMove(tap.lineId, { partnerId: x.id }, tap.answer, { via: 'whatsapp', askedAt: tap.askedAt }, now)
      return reply(movedWords(tap.answer, { label: x.label!, day: shortDay(x.on_date!), from: r.from, to: r.to, code: x.code }), `move ${tap.answer}`)
    }
    const r = await answerChange(tap.changeId, { partnerId: x.id }, tap.answer, { via: 'whatsapp' }, now)
    return reply(changedWords(tap.answer, r.status, x.code), `change ${tap.answer}, ${r.status}`)
  }
  catch (err) {
    if (!(err instanceof BookingError)) throw err
    return reply(cantAnswer(err.message, url), `not taken (${err.statusCode})`)
  }
}

export async function answerPartnerTap(partnerIds: string[], payload: string | null, now = new Date()): Promise<string> {
  const weather = readWeatherTap(payload)
  if (weather && partnerIds.length) return answerWeatherTap(partnerIds, weather, now)
  const tap = readTap(payload)
  const stop = tap ? await stopOf(partnerIds, tap.lineId) : null
  const url = stop ? `${receiptSettings().base}/admin/${stop.slug}/partner` : await partnerPage(partnerIds)
  const [any] = stop ? [{ phone: stop.phone }] : partnerIds.length ? (await getAdminDB().execute(sql`select whatsapp_contact as phone from partner_profile where organization_id = ${partnerIds[0]}::uuid`)).rows as Array<{ phone: string | null }> : []
  if (!any?.phone) return 'no number to answer on'
  const reply = async (m: WhatsAppReply, note: string) => {
    const r = await sendWhatsApp(any.phone!, m, 'Partner reply')
    return `${note}; reply ${r.status}`
  }
  // WhatsApp Web can lose a button's payload: then the page is the way to answer
  if (!tap || !stop) return reply(answerThere(url), tap ? 'not their stop' : 'tap not readable')
  if ((await rulesNow(MESSAGE_RULES)).partnerAnswers !== 'buttons') return reply(answerThere(url), 'answers are taken on their page')
  try {
    if (tap.kind === 'yes') {
      const out = await answerAsPartner(stop.partnerId, stop.lineId, { answer: 'accept' }, { via: 'whatsapp' })
      return reply(saidYes(stop), `${stop.code}: yes, ${out.result}`)
    }
    if (tap.kind === 'confirm') {
      const out = await answerAsPartner(stop.partnerId, stop.lineId, { answer: 'decline', reason: tap.reason }, { via: 'whatsapp' })
      return reply(saidNo(stop), `${stop.code}: no, ${out.result}`)
    }
  }
  catch (err) {
    if (!(err instanceof BookingError)) throw err
    return reply(cantAnswer(err.message, url), `${stop.code}: not taken (${err.statusCode})`)
  }
  // The steps before a no change nothing, but say at once when there is nothing left to answer
  const open = stop.status === 'requested' && stop.bookingStatus === 'awaiting_partner' && (!stop.dueAt || new Date(stop.dueAt) > now)
  if (!open) return reply(cantAnswer('There is nothing left to answer on this one.', url), `${stop.code}: closed`)
  if (tap.kind === 'no') return reply(askReason(stop), `${stop.code}: asked why`)
  if (tap.kind === 'reason') return reply(confirmNo(stop, tap.reason), `${stop.code}: asked to confirm`)
  return reply(askStillOpen(stop, stop.dueAt, now), `${stop.code}: went back`)
}
