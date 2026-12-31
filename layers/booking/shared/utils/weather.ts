/**
 * Weather-aware plans (#135, D181): the rules the forecast job, the booking
 * page and the partner's screens share. Pure functions, unit-tested in
 * tests/unit/booking/weather.test.ts. Forecasts come from MET Norway's
 * Locationforecast (compact), hour by hour in UTC, which is Ghana time.
 */
import type { LineWeather } from '../../../../server/database/schema/booking'
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'
import { brandLead, brandSignOff } from '../../../themes/shared/utils/siteBrand'

export type { LineWeather }

/** One hour of a forecast: rain in that hour (mm), wind (km/h) and temperature (°C) at its start */
export interface WeatherHour { at: string, rainMm: number | null, windKmh: number | null, tempC: number | null }
/** The product's lines (#135): either may be off */
export interface WeatherLines { rainMm: number | null, windKmh: number | null }

/** Forecasts are looked at for trips this many days ahead, and no further */
export const WEATHER_DAYS_AHEAD = 7

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null
const round1 = (n: number | null) => n == null ? null : Math.round(n * 10) / 10

/** MET Norway's compact JSON → hours. Wind comes in m/s; rain is the next hour's amount */
export function parseMetCompact(json: unknown): WeatherHour[] {
  const series = (json as { properties?: { timeseries?: unknown[] } })?.properties?.timeseries
  if (!Array.isArray(series)) return []
  const out: WeatherHour[] = []
  for (const s of series as Array<{ time?: string, data?: { instant?: { details?: Record<string, unknown> }, next_1_hours?: { details?: Record<string, unknown> } } }>) {
    if (typeof s?.time !== 'string' || Number.isNaN(Date.parse(s.time))) continue
    const d = s.data?.instant?.details ?? {}
    const wind = num(d.wind_speed)
    out.push({
      at: new Date(s.time).toISOString(),
      rainMm: round1(num(s.data?.next_1_hours?.details?.precipitation_amount)),
      windKmh: wind == null ? null : Math.round(wind * 3.6),
      tempC: num(d.air_temperature) == null ? null : Math.round(num(d.air_temperature)!)
    })
  }
  return out
}

/** The hours a stop at `time` on `date` lasting `minutes` touches (at least its first hour) */
export function weatherHoursDuring(hours: WeatherHour[], date: string, time: string, minutes: number | null): WeatherHour[] {
  const start = Date.parse(`${date}T${time}:00Z`)
  const end = start + Math.max(60, minutes ?? 60) * 60_000
  return hours.filter((h) => {
    const t = Date.parse(h.at)
    return t + 3_600_000 > start && t < end
  })
}

/** The worst of those hours: the most rain and the strongest wind; the temperature of the first */
export function weatherWorst(hours: WeatherHour[]): { rainMm: number | null, windKmh: number | null, tempC: number | null } {
  const max = (xs: Array<number | null>) => xs.reduce<number | null>((m, x) => x == null ? m : m == null || x > m ? x : m, null)
  return { rainMm: max(hours.map(h => h.rainMm)), windKmh: max(hours.map(h => h.windKmh)), tempC: hours[0]?.tempC ?? null }
}

/** Whether the weather crosses either line the partner set; with no lines set, never */
export function weatherCrosses(w: { rainMm: number | null, windKmh: number | null }, lines: WeatherLines): boolean {
  return (lines.rainMm != null && w.rainMm != null && w.rainMm >= lines.rainMm)
    || (lines.windKmh != null && w.windKmh != null && w.windKmh >= lines.windKmh)
}

export interface DepartureRoom { time: string, room: boolean }

/**
 * A stop's forecast at `checkedAt`: the weather over its time, whether it
 * crosses the lines, every other departure that day with its weather and
 * room, and the better one: under the lines with room, the closest in time
 * to the stop's own (the earlier on a tie). Null when the forecast doesn't
 * reach the stop yet.
 */
export function lineWeather(input: { hours: WeatherHour[], date: string, time: string, minutes: number | null, lines: WeatherLines, departures: DepartureRoom[], checkedAt: Date }): LineWeather | null {
  const span = weatherHoursDuring(input.hours, input.date, input.time, input.minutes)
  if (!span.length) return null
  const w = weatherWorst(span)
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  const options = input.departures
    .filter(d => d.time !== input.time)
    .map((d) => {
      const dw = weatherWorst(weatherHoursDuring(input.hours, input.date, d.time, input.minutes))
      const reached = weatherHoursDuring(input.hours, input.date, d.time, input.minutes).length > 0
      return { time: d.time, rainMm: dw.rainMm, windKmh: dw.windKmh, room: d.room, over: !reached || weatherCrosses(dw, input.lines) }
    })
    .sort((a, b) => toMin(a.time) - toMin(b.time))
  const good = options.filter(o => o.room && !o.over)
    .sort((a, b) => Math.abs(toMin(a.time) - toMin(input.time)) - Math.abs(toMin(b.time) - toMin(input.time)) || toMin(a.time) - toMin(b.time))[0]
  return {
    checkedAt: input.checkedAt.toISOString(),
    rainMm: w.rainMm,
    windKmh: w.windKmh,
    tempC: w.tempC,
    over: weatherCrosses(w, input.lines),
    better: good ? { time: good.time, rainMm: good.rainMm, windKmh: good.windKmh } : null,
    options
  }
}

/**
 * Whether a stop's forecast is due another look: only within 7 days of the
 * trip (and not after it); on the day every hour, before it once a day.
 */
export function weatherDue(onDate: string, lastCheckedAt: string | null, now: Date): boolean {
  const today = now.toISOString().slice(0, 10)
  if (onDate < today) return false
  const ahead = (Date.parse(`${onDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000
  if (ahead > WEATHER_DAYS_AHEAD) return false
  if (!lastCheckedAt) return true
  const since = now.getTime() - Date.parse(lastCheckedAt)
  return onDate === today ? since >= 55 * 60_000 : since >= 20 * 3_600_000
}

/** "rain 4.2 mm, wind 35 km/h": what crossed, in words */
export function weatherWords(w: { rainMm: number | null, windKmh: number | null }, lines: WeatherLines): string {
  const parts: string[] = []
  if (lines.rainMm != null && w.rainMm != null && w.rainMm >= lines.rainMm) parts.push(`rain of ${w.rainMm} mm in an hour`)
  if (lines.windKmh != null && w.windKmh != null && w.windKmh >= lines.windKmh) parts.push(`wind of ${w.windKmh} km/h`)
  return parts.join(' and ')
}

/** The guest's warning, once per stop (#135): plain words, the suggestion, and the booking link */
export function weatherWarning(a: { label: string, day: string, time: string, words: string, better: string | null, askable: boolean, link: string, brand: BrandNames }): { subject: string, text: string, sms: string } {
  const move = !a.askable ? 'Ask us if you\'d like to change anything.' : a.better ? `I'd move it to ${a.better}: it looks dry then.` : 'Have a look at your booking for other times.'
  return {
    subject: `Weather for ${a.label}, ${a.day} ${a.time}`,
    text: [
      `The forecast for ${a.label} on ${a.day} at ${a.time} shows ${a.words}.`,
      move,
      ...(a.askable ? ['A move only happens if the partner says yes, and your plan stays as it is until then.'] : []),
      '',
      `Your booking: ${a.link}`,
      '',
      brandSignOff(a.brand)
    ].join('\n'),
    sms: `${brandLead(a.brand)}: ${a.words} forecast for ${a.label}, ${a.day} ${a.time}. ${a.askable && a.better ? `Move to ${a.better}? ` : ''}${a.link}`
  }
}

/** The partner's notice of a move a guest asked for (#135): what, from when to when, and the link; no guest details */
export function moveNotice(a: { label: string, day: string, from: string, to: string, code: string, link: string, brand: BrandNames, surprise?: boolean }): { subject: string, text: string, sms: string } {
  return {
    subject: `${a.surprise ? 'Surprise · ' : ''}Weather: move ${a.label} on ${a.day} from ${a.from} to ${a.to}? (${a.code})`,
    text: [
      // A surprise says so first, as every notice does (D180)
      ...(a.surprise ? ['It\'s a SURPRISE: don\'t contact the person it\'s for. Reply only through us.', ''] : []),
      `Because of the forecast, the guest asks to move ${a.label} on ${a.day} from ${a.from} to ${a.to}.`,
      'Nothing changes unless you say yes. Please answer before the day:',
      a.link,
      '',
      `Booking ${a.code}.`,
      brandSignOff(a.brand)
    ].join('\n'),
    sms: `${brandLead(a.brand)}: weather.${a.surprise ? ' SURPRISE: don\'t contact the person it\'s for.' : ''} Move ${a.label} ${a.day} from ${a.from} to ${a.to}? ${a.code}. ${a.link}`
  }
}

/** Whether a departure at `time` lasting `minutes` overlaps any of the booking's other stops that day (each a start and minutes) */
export function weatherClashes(time: string, minutes: number | null, others: Array<{ time: string, minutes: number | null }>): boolean {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  const a = toMin(time)
  const b = a + Math.max(60, minutes ?? 60)
  return others.some((o) => {
    const c = toMin(o.time)
    const d = c + Math.max(30, o.minutes ?? 60)
    return a < d && c < b
  })
}

/**
 * Staff's notice of a move a guest asked for on a stop no partner can answer
 * here (#536, D229): the partner has no login yet, or the host runs the stop
 * itself. Staff call the partner and record the answer on the booking's page.
 * No guest details.
 */
export function moveStaffNotice(a: { label: string, day: string, from: string, to: string, code: string, supplier: string | null, link: string, brand: BrandNames, surprise?: boolean }): { subject: string, text: string } {
  return {
    subject: `${a.surprise ? 'Surprise · ' : ''}Weather: move ${a.label} on ${a.day} from ${a.from} to ${a.to}? (${a.code})`,
    text: [
      ...(a.surprise ? ['It\'s a SURPRISE: tell the partner when you call, and don\'t contact the person it\'s for.', ''] : []),
      `Because of the forecast, the guest asks to move ${a.label} on ${a.day} from ${a.from} to ${a.to}.`,
      a.supplier ? `${a.supplier} can't answer here yet: call them, then record their yes or no on the booking before the day:` : 'You run this stop: record your yes or no on the booking before the day:',
      a.link,
      '',
      'Nothing moves until you record a yes.',
      brandSignOff(a.brand)
    ].join('\n')
  }
}

/** The guest's message once the move they asked for is answered (#536, D229): yes with the new time, or no with the time kept (`from`, the stop's time now) */
export function moveAnswerMessage(a: { label: string, day: string, from: string, to: string, answer: 'yes' | 'no', link: string, brand: BrandNames }): { subject: string, text: string, sms: string } {
  const yes = a.answer === 'yes'
  const line = yes
    ? `Good news: ${a.label} on ${a.day} now starts at ${a.to}, as you asked.`
    : `${a.label} on ${a.day} can't move to ${a.to}, so it stays at ${a.from}. Ask us if you'd like to change anything else.`
  return {
    subject: yes ? `${a.label} moved to ${a.to}, ${a.day}` : `${a.label} stays at ${a.from}, ${a.day}`,
    text: [line, ...(yes ? ['Nothing else in your plan changes, and the price is the same.'] : []), '', `Your booking: ${a.link}`, '', brandSignOff(a.brand)].join('\n'),
    sms: `${brandLead(a.brand)}: ${yes ? `${a.label} ${a.day} moved to ${a.to}.` : `${a.label} ${a.day} stays at ${a.from}; it can't be moved.`} ${a.link}`
  }
}
