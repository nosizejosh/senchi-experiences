import { computed, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue'

/**
 * What a page last had, kept when the next refresh fails (#1113, D476): on a
 * trip day the signal goes, and the numbers to ring must not go with it. A
 * page that is no longer theirs (signed out, off the roster, gone) closes.
 */
export function useLastGood<T>(fresh: Ref<T | null | undefined>, error: Ref<{ statusCode?: number, status?: number } | null | undefined>): { shown: ComputedRef<T | null>, /** Said above the page while what is on it is from earlier */ stale: ComputedRef<string | null> } {
  const last = shallowRef<T | null>(fresh.value ?? null)
  const at = ref(new Date())
  watch(fresh, (v) => {
    if (!v) return
    last.value = v
    at.value = new Date()
  }, { flush: 'sync' })
  const shut = computed(() => [401, 403, 404].includes(error.value?.statusCode ?? error.value?.status ?? 0))
  return {
    shown: computed(() => shut.value ? null : last.value),
    stale: computed(() => error.value && last.value && !shut.value ? `No signal, or no answer. This is from ${at.value.toISOString().slice(11, 16)}, and it tries again by itself.` : null)
  }
}
