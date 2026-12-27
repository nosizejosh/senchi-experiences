/**
 * A shared trip plan from the guest's side (#99, D160): the member's token
 * kept on this phone (localStorage, one per group; never a cookie), and the
 * calls the group page and its sheets make with it.
 */
import type { GroupView } from '../../server/utils/groupData'

export type { GroupView }
export type GroupQuestionView = GroupView['questions'][number]
export type GroupStopView = GroupView['stops'][number]

export function readGroupToken(code: string): string | null {
  try {
    return localStorage.getItem(groupTokenKey(code))
  }
  catch {
    return null
  }
}
export function keepGroupToken(code: string, token: string | null) {
  try {
    if (token) localStorage.setItem(groupTokenKey(code), token)
    else localStorage.removeItem(groupTokenKey(code))
  }
  catch { /* storage off: the member stays joined until the page closes */ }
}

/** The error a person can read, from a refused call */
export const groupError = (e: unknown, fallback = 'That didn\'t work. Check your connection and try again.') =>
  (e as { data?: { statusMessage?: string }, statusMessage?: string })?.data?.statusMessage || (e as { statusMessage?: string })?.statusMessage || fallback

export function useGroupApi(code: string) {
  const headers = (): Record<string, string> => {
    const t = readGroupToken(code)
    return t ? { [GROUP_MEMBER_HEADER]: t } : {}
  }
  return {
    get: (since?: number, opts: { stamp?: string, check?: boolean, open?: string } = {}) => $fetch<GroupView | { same: true, version: number }>(`/api/groups/${code}`, { headers: headers(), query: { ...(since ? { since } : {}), ...(opts.stamp ? { m: opts.stamp } : {}), ...(opts.open ? { o: opts.open } : {}), ...(opts.check ? { check: 1 } : {}) } }),
    act: (body: Record<string, unknown>) => $fetch<{ ok: true, version?: number }>(`/api/groups/${code}/act`, { method: 'POST', headers: headers(), body }),
    /** Split payment (#101): organisers preview, start, cover and take out; a payer takes themselves out */
    split: (body: Record<string, unknown>) => $fetch<Record<string, unknown>>(`/api/groups/${code}/split`, { method: 'POST', headers: headers(), body }),
    /** My share's checkout: the server works out the amount */
    /** My share, or my part of a weather change (#642) */
    pay: (change?: string) => $fetch<{ authorizationUrl: string, amountPesewas: number }>(`/api/groups/${code}/pay`, { method: 'POST', headers: headers(), body: change ? { change } : {} }),
    join: (body: { firstName: string, phone: string, code?: string, back?: boolean }) => $fetch<{ token: string, memberId: string }>(`/api/groups/${code}/join`, { method: 'POST', body })
  }
}

/** Send a code: to join a group (its code) or to start one (the occasion's slug); the server words the text */
export const sendGroupCode = (phone: string, forWhat: { group: string } | { theme: string }) =>
  $fetch<{ sent: boolean, why?: string, whatsapp?: boolean }>('/api/groups/codes', { method: 'POST', body: { phone, ...forWhat } })

/** Still open now: a question can pass its closing time between two looks (the server refuses late votes anyway) */
export const stillOpen = (q: { open: boolean, closesAt: string | null }, now = Date.now()) => q.open && (!q.closesAt || Date.parse(q.closesAt) > now)
