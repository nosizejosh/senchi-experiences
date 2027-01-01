/**
 * Prices and dates in British English without Intl (#243). The first Intl
 * formatter a page builds costs a phone about 50 ms while it loads the
 * locale data, and guest pages only need cedis with commas and UTC dates
 * like "Sat 5 Dec". Same output as toLocaleString / toLocaleDateString for
 * the options used here (tests/unit/catalogue/intl-format.test.ts); anything
 * else falls back to Intl.
 */
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const SIMPLE_DATE = new Set(['weekday', 'day', 'month', 'year', 'timeZone'])

/** Same as date.toLocaleDateString('en-GB', options) for UTC dates with weekday, day, month and year */
export function formatDate(date: Date, options: Intl.DateTimeFormatOptions, locale = 'en-GB'): string {
  const simple = locale === 'en-GB' && options.timeZone === 'UTC'
    && Object.keys(options).every(k => SIMPLE_DATE.has(k))
    && (!options.weekday || options.weekday === 'long' || options.weekday === 'short')
    && (!options.day || options.day === 'numeric')
    && (!options.month || options.month === 'long' || options.month === 'short')
    && (!options.year || options.year === 'numeric')
  if (!simple) return date.toLocaleDateString(locale, options)
  const parts: string[] = []
  if (options.weekday) { const w = WEEKDAY[date.getUTCDay()]!; parts.push(options.weekday === 'short' ? w.slice(0, 3) : w) }
  if (options.day) parts.push(String(date.getUTCDate()))
  if (options.month) { const m = MONTH[date.getUTCMonth()]!; parts.push(options.month === 'short' ? (m === 'September' ? 'Sept' : m.slice(0, 3)) : m) }
  if (options.year) parts.push(String(date.getUTCFullYear()))
  return parts.join(' ')
}

/** Same as n.toLocaleString('en-GB' or 'en-GH', options) for a fixed number of decimals and comma thousands */
export function formatNumber(n: number, options: Intl.NumberFormatOptions = {}, locale = 'en-GB'): string {
  const min = options.minimumFractionDigits
  const max = options.maximumFractionDigits
  const keys = Object.keys(options).every(k => k === 'minimumFractionDigits' || k === 'maximumFractionDigits')
  const digits = min === undefined && max === undefined ? (Number.isInteger(n) ? 0 : null) : (min === max ? min : null)
  if ((locale !== 'en-GB' && locale !== 'en-GH') || !keys || digits == null || !Number.isFinite(n) || digits > 4) return n.toLocaleString(locale, options)
  const [whole, frac] = Math.abs(n).toFixed(digits).split('.')
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${n < 0 && Number(n.toFixed(digits)) !== 0 ? '-' : ''}${grouped}${frac ? `.${frac}` : ''}`
}

/** "2 hours", "90 minutes", "5 hours 30 minutes" */
export function durationWords(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null
  if (minutes < 120 && minutes % 60) return `${minutes} minutes`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${h} hour${h === 1 ? '' : 's'}${m ? ` ${m} minutes` : ''}`
}
