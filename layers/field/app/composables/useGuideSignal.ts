/** No signal, by what the phone says; false until the page runs (#1128) */
export function useGuideSignal() {
  const offline = ref(false)
  const look = () => { offline.value = !navigator.onLine }
  onMounted(() => {
    look()
    window.addEventListener('offline', look)
    window.addEventListener('online', look)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('offline', look)
    window.removeEventListener('online', look)
  })
  return offline
}
