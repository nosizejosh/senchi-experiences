/**
 * Meta's Marketing API (#1097, D502): what an ad set spent each day, whether
 * it runs, and turning it off or on. Nothing here is asked unless a token and
 * the ad account's number are set, and Channel cost is on (`channelCost.ts`).
 *
 * - **The token is a secret.** It goes in the `authorization` header alone,
 *   never in an address, a log, an error or an answer of ours. Meta's own
 *   "next page" address can carry it, so pages are asked for by their cursor.
 * - **Meta's words are never passed on:** a refusal is one of ours, by its code.
 * - The shapes are Meta's reference, as read on 31 Dec 2026; its pages are in
 *   docs/code/90-channel-cost.md
 */
import { microsFrom } from '../../shared/measures/channelCost'

/** Meta's version of the Graph API; NUXT_META_ADS_API_VERSION overrides it when Meta retires one */
const DEFAULT_VERSION = 'v26.0'
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/
const PAGE = 200
/** Pages asked for in one go: past it something is wrong, and half an answer is worse than none */
const MOST_PAGES = 25
const TIMEOUT_MS = 15_000

/** Settings, read when used so a change needs a restart, not a release */
export function metaAdsSettings(env: Record<string, string | undefined> = process.env) {
  const read = (k: string) => String(env[k] || '').trim()
  const token = read('NUXT_META_ADS_TOKEN')
  const account = read('NUXT_META_ADS_ACCOUNT_ID').replace(/^act_/, '')
  const version = /^v\d{2}\.\d$/.test(read('NUXT_META_ADS_API_VERSION')) ? read('NUXT_META_ADS_API_VERSION') : DEFAULT_VERSION
  // A stand-in for tests: only on localhost, never in production
  const override = read('NUXT_META_ADS_API_BASE').replace(/\/$/, '')
  const standIn = LOCAL.test(override) && env.NUXT_SITE_ENV !== 'production'
  const missing = [!token && 'NUXT_META_ADS_TOKEN', !/^\d{5,25}$/.test(account) && 'NUXT_META_ADS_ACCOUNT_ID'].filter(Boolean) as string[]
  return { on: !missing.length, missing, token, account, base: `${standIn ? override : 'https://graph.facebook.com'}/${version}` }
}

/** Meta said no, or nothing: `message` is ours and safe to show and keep. `unchanged`: whatever was asked for surely didn't happen */
export class MetaAdsError extends Error {
  constructor(message: string, readonly code: number | null = null, readonly unchanged = false) { super(message); this.name = 'MetaAdsError' }
}
/** Meta's error codes, from the ad set's reference and its rate limits */
export function metaAdsRefusal(code: number | null): string {
  if (code === 190 || code === 102) return 'Meta doesn\'t take our token any more. Make a new one and set it in Railway.'
  if (code === 10 || (code != null && code >= 200 && code < 300)) return 'Our token isn\'t allowed to do that at Meta: it needs ads_read and ads_management on this ad account.'
  if (code === 4 || code === 17 || code === 32 || code === 613 || (code != null && code >= 80000 && code < 80100)) return 'Meta asked us to slow down. Try again in an hour.'
  if (code === 2635) return 'Meta has retired the version of its API we use.'
  if (code === 100 || code === 803) return 'Meta doesn\'t know this ad set, or won\'t show it to us.'
  return code == null ? 'Meta didn\'t answer. Try again in a few minutes.' : `Meta refused (code ${code}).`
}

/** All that is ever sent to be changed: an ad set, on or off */
type Change = { status: 'ACTIVE' | 'PAUSED' }
type Ask = (path: string, query?: Record<string, string>, body?: Change) => Promise<Record<string, unknown>>
const asker = (s: ReturnType<typeof metaAdsSettings>): Ask => async (path, query = {}, body) => {
  let res: Response
  let said: Record<string, unknown> | null
  try {
    res = await fetch(`${s.base}/${path}?${new URLSearchParams(query)}`, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${s.token}` },
      ...(body ? { body: new URLSearchParams(body) } : {}),
      // Never followed: the token would go along
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    said = await res.json().catch(() => null) as Record<string, unknown> | null
  }
  catch { throw new MetaAdsError(metaAdsRefusal(null)) }
  const code = (said?.error as { code?: unknown } | undefined)?.code
  if (!res.ok || !said || said.error) throw new MetaAdsError(metaAdsRefusal(Number.isInteger(code) ? Number(code) : null), Number.isInteger(code) ? Number(code) : null)
  return said
}

/** An ad set as Meta has it. `on`: its own switch. `running`: nothing above it is off either */
export interface AdSet { id: string, name: string, on: boolean, running: boolean }
const FIELDS = 'id,name,status,effective_status,account_id'
/** What Meta calls an ad set that isn't shown, whatever its own switch says */
const STOPPED = new Set(['PAUSED', 'CAMPAIGN_PAUSED', 'DELETED', 'ARCHIVED'])
const asAdSet = (x: Record<string, unknown>): AdSet => ({
  id: String(x.id), name: String(x.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || String(x.id), on: x.status === 'ACTIVE', running: x.status === 'ACTIVE' && !STOPPED.has(String(x.effective_status))
})

export function metaAds(env: Record<string, string | undefined> = process.env) {
  const s = metaAdsSettings(env)
  if (!s.on) throw new MetaAdsError('Meta isn\'t connected.')
  const ask = asker(s)
  /** Every page of a list, by its cursor */
  const all = async (path: string, query: Record<string, string>) => {
    const rows: Record<string, unknown>[] = []
    let after = ''
    for (let page = 0; page < MOST_PAGES; page++) {
      const r = await ask(path, { ...query, limit: String(PAGE), ...(after ? { after } : {}) })
      if (!Array.isArray(r.data)) throw new MetaAdsError(metaAdsRefusal(null))
      rows.push(...r.data as Record<string, unknown>[])
      const paging = r.paging as { cursors?: { after?: unknown }, next?: unknown } | undefined
      if (!paging?.next) return rows
      if (typeof paging.cursors?.after !== 'string' || !paging.cursors.after) break
      after = paging.cursors.after
    }
    throw new MetaAdsError('Meta\'s answer didn\'t come to an end, so none of it was kept.')
  }
  /** One of our own account's, or a refusal: an ad set of somebody else's is never read or touched */
  const adSet = async (id: string): Promise<AdSet> => {
    const x = await ask(id, { fields: FIELDS })
    if (String(x.id) !== id || String(x.account_id).replace(/^act_/, '') !== s.account) throw new MetaAdsError('That ad set isn\'t in our ad account.')
    return asAdSet(x)
  }
  return {
    adSet,
    async adSets(): Promise<AdSet[]> {
      return (await all(`act_${s.account}/adsets`, { fields: FIELDS })).map(asAdSet)
    },
    /** What one ad set spent on each day from `from` to `to`, in millionths of the account's money. Meta leaves out a day with nothing */
    async spend(id: string, from: string, to: string): Promise<{ currency: string, days: Map<string, number> }> {
      const account = await ask(`act_${s.account}`, { fields: 'currency' })
      const currency = String(account.currency ?? '')
      if (!/^[A-Z]{3}$/.test(currency)) throw new MetaAdsError(metaAdsRefusal(null))
      const rows = await all(`${id}/insights`, { level: 'adset', fields: 'adset_id,spend', time_increment: '1', time_range: JSON.stringify({ since: from, until: to }) })
      const days = new Map<string, number>()
      for (const r of rows) {
        const [day, micros] = [String(r.date_start), microsFrom(r.spend)]
        // Anything but one of the days asked for, once, means we read it wrong
        if (micros == null || r.date_stop !== r.date_start || day < from || day > to || days.has(day) || (r.adset_id != null && String(r.adset_id) !== id)) throw new MetaAdsError('Meta\'s spend didn\'t read as one amount a day, so none of it was kept.')
        days.set(day, micros)
      }
      return { currency, days }
    },
    /** Turns it on or off, and reads it back: what Meta says it is now, not what we asked for */
    async turn(id: string, on: boolean): Promise<AdSet> {
      await adSet(id)
      // A refusal with a code is Meta's no; without one the answer was lost, and it may have been done
      const r = await ask(id, {}, { status: on ? 'ACTIVE' : 'PAUSED' }).catch((e) => { throw e instanceof MetaAdsError && e.code != null ? new MetaAdsError(e.message, e.code, true) : e })
      if (r.success !== true) throw new MetaAdsError('Meta didn\'t say it was done. Look at the ad set in Ads Manager.')
      const now = await adSet(id)
      if (now.on !== on) throw new MetaAdsError(`Meta still has it ${on ? 'off' : 'on'}. Look at it in Ads Manager.`, null, true)
      return now
    }
  }
}
export type MetaAds = ReturnType<typeof metaAds>
