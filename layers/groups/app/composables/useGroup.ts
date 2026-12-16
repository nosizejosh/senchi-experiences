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
    get: (since?: number) => $fetch<GroupView | { same: true, version: number }>(`/api/groups/${code}`, { headers: headers(), query: since ? { since } : {} }),
    act: (body: Record<string, unknown>) => $fetch<{ ok: true, version?: number }>(`/api/groups/${code}/act`, { method: 'POST', headers: headers(), body }),
    join: (body: { firstName: string, phone: string, code?: string }) => $fetch<{ token: string, memberId: string }>(`/api/groups/${code}/join`, { method: 'POST', body })
  }
}

export const sendGroupCode = (phone: string, name: string) =>
  $fetch<{ sent: boolean, why?: string }>('/api/groups/codes', { method: 'POST', body: { phone, name } })
