/** The trip-day board, as the server sends it and the page shows it (#1112, D474). Pure, unit-tested */
import type { IncidentLine } from './incidentView'
import type { Emergency } from './runbooks'
import { shortDay } from '../../../booking/shared/utils/partnerPortal'

export type AnswerState = 'yes' | 'waiting' | 'to_price'
export interface BoardDriver { name: string, phone: string, car: string, version: number, withGuest: boolean, /** They are sent it at this time; null once that has passed */ goesAt: string | null, byHand: boolean }
export interface BoardCall { id: string, title: string, status: 'calling' | 'taken' | 'nobody', by: string | null, calls: number, since: string, /** The incident it is about (#1113) */ incident: string | null, /** It is about a scout: what they reported, or one who isn't back (#1108) */ field: boolean }
export interface BoardStop {
  lineId: string, label: string, date: string, /** A stay that began before today: the day it checks out (#1113) */ staying: string | null, time: string, place: string | null
  runBy: string, own: boolean, phone: string | null
  answer: AnswerState, dueAt: string | null
  transfer: boolean, driver: BoardDriver | null
  weather: { rainMm: number | null, windKmh: number | null, tempC: number | null, over: boolean, checkedAt: string } | null
  /** What was last tapped on the day: "Arrived 10:02" */
  tapped: string | null
  call: BoardCall | null
  /** Where it is, to find a hospital near it (#1113) */
  at: { lat: number, lng: number } | null
  /** When its partner was last asked again */
  askedAt: string | null
}
export interface BoardTrip {
  code: string, host: string, hostSlug: string, occasion: string, guests: number, date: string, days: number
  /** Yesterday's: nothing is chased any more, but it may still have gone wrong (#1113) */
  over: boolean
  /** Its first name, for a voice on the phone; the number is opened by itself and written down */
  lead: string, surprise: boolean, calm: boolean
  leftPesewas: number, onCredit: boolean
  /** An incident is open on it (#1113) */
  trouble: boolean
  stops: BoardStop[]
}
export interface Board { today: string, tomorrow: string, minute: number, trips: { yesterday: BoardTrip[], today: BoardTrip[], tomorrow: BoardTrip[] }, onDuty: string[], calls: BoardCall[], roster: boolean, handMinutes: number, detailsBy: number, /** What is open now (#1113), and what an emergency needs, here before anything is asked for */ incidents: IncidentLine[], within: number, emergency: Emergency, numberDays: number, hospitalKm: number, /** Scouts report and check in: there is a page for it (#1108) */ field: boolean }

export type Need = 'trouble' | 'answer' | 'driver' | 'weather' | 'money' | 'call'
/** What a trip still needs, the most pressing first: what the board counts and sorts by */
export function tripNeeds(t: BoardTrip): Need[] {
  const out: Need[] = []
  if (t.trouble) out.push('trouble')
  if (t.stops.some(s => s.call && s.call.status !== 'taken')) out.push('call')
  if (t.over) return out
  if (t.stops.some(s => s.answer !== 'yes')) out.push('answer')
  if (t.stops.some(s => s.transfer && !s.driver?.withGuest && !s.driver?.goesAt && !s.tapped)) out.push('driver')
  if (t.stops.some(s => s.weather?.over)) out.push('weather')
  if (t.leftPesewas > 0 && !t.onCredit) out.push('money')
  return out
}
/** Whoever needs most is first; then by when the day starts */
export const boardOrder = (trips: BoardTrip[]) => [...trips].sort((a, b) => {
  const [x, y] = [tripNeeds(a).filter(n => n !== 'money').length, tripNeeds(b).filter(n => n !== 'money').length]
  return Number(y > 0) - Number(x > 0) || (a.stops[0]?.time ?? '').localeCompare(b.stops[0]?.time ?? '') || a.code.localeCompare(b.code)
})
export const NEED_WORDS: Record<Need, string> = { trouble: 'Something went wrong', call: 'Someone is being called', answer: 'A stop has no yes yet', driver: 'The guest hasn\'t their driver', weather: 'Weather over the line', money: 'Money left to pay' }

export const stopAnswerWords = (s: Pick<BoardStop, 'answer' | 'own'>) => s.answer === 'yes' ? s.own ? 'Our own' : 'Confirmed' : s.answer === 'waiting' ? 'No answer yet' : 'Still to price'
/** "2.4 mm rain, wind 18 km/h, 31°"; what the forecast doesn't have is left out */
export const weatherLine = (w: NonNullable<BoardStop['weather']>) => [w.rainMm != null ? w.rainMm > 0 ? `${w.rainMm} mm rain` : 'dry' : null, w.windKmh != null ? `wind ${Math.round(w.windKmh)} km/h` : null, w.tempC != null ? `${Math.round(w.tempC)}°` : null].filter(Boolean).join(', ') || 'No forecast yet'
export const callWords = (c: BoardCall) => c.status === 'taken' ? `${c.by} ${c.by === 'You' ? 'have' : 'has'} it` : c.status === 'nobody' ? 'Nobody on duty answered' : `Calling, ${c.calls} ${c.calls === 1 ? 'call' : 'calls'} so far`
export const boardDay = (date: string) => shortDay(date)
