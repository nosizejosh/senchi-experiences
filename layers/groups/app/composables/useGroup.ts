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

/*
 * Tour organisers (#892, D418): an approved organiser's phone keeps how many
 * people they may plan for, and the planner offers it. It opens nothing: the
 * server decides who organises what. Here, in a file the planner downloads
 * already: a file of its own costs it 300 bytes more, and it has little to
 * spare of its 200 KB of JavaScript (D53).
 */
const ORGANISER_FLAG = 'senchi:organiser'

export function readOrganiserMax(): number {
  try {
    const n = Number(localStorage.getItem(ORGANISER_FLAG))
    return Number.isInteger(n) && n > 0 ? Math.min(n, 200) : 0
  }
  catch {
    return 0
  }
}
export function keepOrganiserMax(max: number | null) {
  try {
    if (max) localStorage.setItem(ORGANISER_FLAG, String(max))
    else localStorage.removeItem(ORGANISER_FLAG)
  }
  catch { /* storage off: the planner keeps the occasion's own largest group */ }
}

/**
 * The largest group the planner offers (D418): the occasion's own, more on an
 * approved organiser's phone, and never less than a shared plan already has,
 * so opening one never shrinks it.
 */
export function useLargestGroup(own: MaybeRefOrGetter<number>) {
  const more = ref(0)
  onMounted(() => { more.value = Math.max(more.value, readOrganiserMax()) })
  return {
    largest: computed(() => Math.min(Math.max(toValue(own), more.value), 200)),
    /** A shared plan's own size, before it is put on the page */
    make: (guests: number) => { more.value = Math.max(more.value, guests) }
  }
}
