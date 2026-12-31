/**
 * The album from the guest's side (#133, D210, D241): the album key kept on
 * this phone (localStorage, one per album; the server also set it as an
 * HttpOnly cookie for photos and the page), and the calls the album page and
 * its sheets make with it. Changes always send the key in the header.
 */
import type { AlbumView } from '../../server/utils/memoryData'
import { GROUP_MEMBER_HEADER } from '../../../groups/shared/utils/groupPlan'
import { MEMORY_KEY_HEADER } from '../../shared/utils/memories'

export type { AlbumView }
export type AlbumItem = AlbumView['items'][number]

interface Kept { key: string, keptUntil: string }
const storeKey = (code: string) => `senchi:album:${code}`

export function readAlbumKey(code: string): Kept | null {
  try {
    const v = JSON.parse(localStorage.getItem(storeKey(code)) || 'null')
    return v && typeof v.key === 'string' ? v : null
  }
  catch {
    return null
  }
}
export function keepAlbumKey(code: string, kept: Kept | null) {
  try {
    if (kept) localStorage.setItem(storeKey(code), JSON.stringify(kept))
    else localStorage.removeItem(storeKey(code))
  }
  catch { /* storage off: the cookie still opens the album on this browser */ }
}
const groupToken = (code: string) => {
  try {
    return localStorage.getItem(`senchi:group:${code}`)
  }
  catch {
    return null
  }
}

/** The error a person can read, from a refused call */
export const albumError = (e: unknown, fallback = 'That didn\'t work. Check your connection and try again.') =>
  (e as { data?: { statusMessage?: string }, statusMessage?: string })?.data?.statusMessage || (e as { statusMessage?: string })?.statusMessage || fallback
export const statusOf = (e: unknown) => (e as { statusCode?: number, response?: { status?: number } })?.statusCode ?? (e as { response?: { status?: number } })?.response?.status ?? 0

export function useMemoriesApi(code: string) {
  const headers = (): Record<string, string> => {
    const k = readAlbumKey(code)
    return k ? { [MEMORY_KEY_HEADER]: k.key } : {}
  }
  /**
   * This phone's album key: renew the cookie with a key it has, or get one
   * with the group's token. 'none' when it has neither (a stranger);
   * { before } when the album hasn't opened yet; 'gone' when the key it kept
   * opens nothing any more (the album ended, or this person left the trip).
   */
  async function key(retry = true): Promise<'ok' | 'none' | 'gone' | { before: string }> {
    const have = readAlbumKey(code)
    try {
      if (have) {
        const r = await $fetch<{ keptUntil: string }>(`/api/memories/${code}/key`, { method: 'POST', headers: headers() })
        keepAlbumKey(code, { key: have.key, keptUntil: r.keptUntil })
        return 'ok'
      }
      const token = groupToken(code)
      if (!token) return 'none'
      const r = await $fetch<{ key: string, keptUntil: string }>(`/api/memories/${code}/key`, { method: 'POST', headers: { [GROUP_MEMBER_HEADER]: token } })
      keepAlbumKey(code, r)
      return 'ok'
    }
    catch (e) {
      const s = statusOf(e)
      if (s === 409) return { before: String((e as { data?: { data?: { opensOn?: string } } })?.data?.data?.opensOn ?? '') }
      if (have && (s === 404 || s === 401)) {
        // Replaced by a key from another visit: the group's token can issue a new one, once
        if (retry && groupToken(code)) {
          keepAlbumKey(code, null)
          const again = await key(false)
          if (again !== 'ok') keepAlbumKey(code, have)
          return again === 'none' ? 'gone' : again
        }
        return 'gone'
      }
      return s === 401 || s === 404 ? 'none' : 'gone'
    }
  }
  return {
    headers,
    key,
    get: (since?: string) => $fetch<AlbumView | { same: true, stamp: string }>(`/api/memories/${code}`, { headers: headers(), query: since ? { since } : {} }),
    act: (body: { do: 'heart' | 'unheart' | 'hide' | 'unhide' | 'remove' | 'take_back', item: string } | { do: 'allow', item: string, words: string, ai: boolean }) => $fetch<{ ok: true }>(`/api/memories/${code}/act`, { method: 'POST', headers: headers(), body }),
    parts: (shelf?: 'partner') => $fetch<{ parts: number, items: number }>(`/api/memories/${code}/all`, { headers: headers(), query: { count: 1, ...shelf ? { shelf } : {} } }),
    /** Show them in the main album: the photographer's set on the wall too, for this person (#587) */
    settings: (body: { showPartner: boolean }) => $fetch<{ showPartner: boolean }>(`/api/memories/${code}/settings`, { method: 'POST', headers: headers(), body }),
    /** An organiser's one-time link for a surprise's guest of honour (D258) */
    invite: () => $fetch<{ path: string, expiresAt: string, forName: string }>(`/api/memories/${code}/invite`, { method: 'POST', headers: headers() })
  }
}
