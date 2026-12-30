/** The trip-day board, as the server sends it and the page shows it (#1112, D474). Pure, unit-tested */
import { shortDay } from '../../../booking/shared/utils/partnerPortal'

export type AnswerState = 'yes' | 'waiting' | 'to_price'
export interface BoardDriver { name: string, phone: string, car: string, version: number, withGuest: boolean, byHand: boolean }
export interface BoardCall { id: string, title: string, status: 'calling' | 'taken' | 'nobody', by: string | null, calls: number, since: string }
export interface BoardStop {
  lineId: string, label: string, date: string, time: string, place: string | null
  runBy: string, own: boolean, phone: string | null
  answer: AnswerState, dueAt: string | null
  transfer: boolean, driver: BoardDriver | null
  weather: { rainMm: number | null, windKmh: number | null, tempC: number | null, over: boolean, checkedAt: string } | null
  /** What was last tapped on the day: "Arrived 10:02" */
  tapped: string | null
  call: BoardCall | null
  /** When its partner was last asked again */
  askedAt: string | null
}
export interface BoardTrip {
  code: string, host: string, hostSlug: string, occasion: string, guests: number, date: string, days: number
  /** Its first name, for a voice on the phone; the number is opened by itself and written down */
  lead: string, surprise: boolean, calm: boolean
  leftPesewas: number, onCredit: boolean
  stops: BoardStop[]
}
export interface Board { today: string, tomorrow: string, minute: number, trips: { today: BoardTrip[], tomorrow: BoardTrip[] }, onDuty: string[], calls: BoardCall[], roster: boolean, handMinutes: number, detailsBy: number }

export type Need = 'answer' | 'driver' | 'weather' | 'money' | 'call'
/** What a trip still needs, the most pressing first: what the board counts and sorts by */
export function tripNeeds(t: BoardTrip): Need[] {
  const out: Need[] = []
  if (t.stops.some(s => s.call && s.call.status !== 'taken')) out.push('call')
  if (t.stops.some(s => s.answer !== 'yes')) out.push('answer')
  if (t.stops.some(s => s.transfer && !s.driver?.withGuest && !s.tapped)) out.push('driver')
  if (t.stops.some(s => s.weather?.over)) out.push('weather')
  if (t.leftPesewas > 0 && !t.onCredit) out.push('money')
  return out
}
/** Whoever needs most is first; then by when the day starts */
export const boardOrder = (trips: BoardTrip[]) => [...trips].sort((a, b) => {
  const [x, y] = [tripNeeds(a).filter(n => n !== 'money').length, tripNeeds(b).filter(n => n !== 'money').length]
  return Number(y > 0) - Number(x > 0) || (a.stops[0]?.time ?? '').localeCompare(b.stops[0]?.time ?? '') || a.code.localeCompare(b.code)
})
export const NEED_WORDS: Record<Need, string> = { call: 'Someone is being called', answer: 'A stop has no yes yet', driver: 'The guest hasn\'t their driver', weather: 'Weather over the line', money: 'Money left to pay' }

export const stopAnswerWords = (s: Pick<BoardStop, 'answer' | 'own'>) => s.answer === 'yes' ? s.own ? 'Our own' : 'Confirmed' : s.answer === 'waiting' ? 'No answer yet' : 'Still to price'
/** "2.4 mm rain, wind 18 km/h, 31°"; what the forecast doesn't have is left out */
export const weatherLine = (w: NonNullable<BoardStop['weather']>) => [w.rainMm != null ? w.rainMm > 0 ? `${w.rainMm} mm rain` : 'dry' : null, w.windKmh != null ? `wind ${Math.round(w.windKmh)} km/h` : null, w.tempC != null ? `${Math.round(w.tempC)}°` : null].filter(Boolean).join(', ') || 'No forecast yet'
export const callWords = (c: BoardCall) => c.status === 'taken' ? `${c.by} ${c.by === 'You' ? 'have' : 'has'} it` : c.status === 'nobody' ? 'Nobody on duty answered' : `Calling, ${c.calls} ${c.calls === 1 ? 'call' : 'calls'} so far`
export const boardDay = (date: string) => shortDay(date)
