/**
 * Whether this phone can put the app on its home screen, and how (#96, #980):
 * the browser's own prompt where it offers one, Safari's menu on iPhone and
 * iPad. Shared by Get the app (InstallApp) and the card (KeepOnPhone).
 */
type Pwa = { isPWAInstalled?: boolean, showInstallPrompt?: boolean, install?: () => Promise<{ outcome: string } | undefined> }

export function useAppInstall() {
  const pwa = (useNuxtApp() as unknown as { $pwa?: Pwa }).$pwa
  /** The phone has been asked everything below */
  const known = ref(false)
  const ios = ref(false)
  const standalone = ref(true)
  /** Still on this phone, though this is a browser tab: Chrome on Android can say; elsewhere it can't be known */
  const onPhone = ref(false)
  /** This browser can be asked that at all */
  const canAsk = ref(false)
  onMounted(async () => {
    const ua = navigator.userAgent
    ios.value = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    standalone.value = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
    try {
      const apps = await (navigator as unknown as { getInstalledRelatedApps?: () => Promise<unknown[]> }).getInstalledRelatedApps?.()
      canAsk.value = !!apps
      onPhone.value = !!apps?.length
    }
    catch { /* can't be asked here */ }
    known.value = true
  })
  const inApp = computed(() => standalone.value || !!pwa?.isPWAInstalled)
  const canPrompt = computed(() => !!pwa?.showInstallPrompt)
  /** Ask the browser; true once the guest said yes */
  async function install(): Promise<boolean> {
    return (await pwa?.install?.())?.outcome === 'accepted'
  }
  return { known, ios, inApp, onPhone, canAsk, canPrompt, install }
}
