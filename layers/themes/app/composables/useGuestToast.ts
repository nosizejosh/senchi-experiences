/**
 * Toasts on guest pages (#243): "Saved to My saves" with Change list and
 * Undo, and the like. A few lines of state instead of Nuxt UI's toaster, so
 * guest pages don't load <UApp>, reka-ui and tailwind-merge (D53's speed
 * bar). One toast at a time: a new one replaces the last; one with the same
 * id updates in place. Shown by GuestToaster in the guest layout.
 */
export interface GuestToastAction { label: string, onClick: () => void, main?: boolean }
export interface GuestToast { id: string, title: string, tone?: 'info' | 'warning', duration?: number, actions?: GuestToastAction[] }

let seq = 0

export function useGuestToast() {
  const current = useState<GuestToast | null>('guest-toast', () => null)
  return {
    current,
    add(t: Omit<GuestToast, 'id'> & { id?: string }) {
      current.value = { duration: 5000, tone: 'info', ...t, id: t.id ?? `t${++seq}` }
    },
    remove(id?: string) {
      if (!id || current.value?.id === id) current.value = null
    }
  }
}
