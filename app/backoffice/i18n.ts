/**
 * vue-i18n for the back office only (D58).
 *
 * BackofficeShell calls installBackofficeI18n() in its setup, before any
 * back-office page, layout or menu renders, on the server and in the
 * browser. Guest pages never render BackofficeShell, so vue-i18n and its
 * messages stay out of their JavaScript (about 18 KB compressed, #259).
 * Moving between guest and back-office pages reloads the page
 * (app/middleware/shell-switch.global.ts), so each page load has one mode.
 *
 * Global messages: i18n/locales/<code>.json. Component messages: <i18n>
 * blocks, read by useI18n() in that component. Both are compiled at build
 * time by @intlify/unplugin-vue-i18n (nuxt.config.ts).
 */
import { createI18n } from 'vue-i18n'
import en from '../../i18n/locales/en.json'

type WithI18n = { _backofficeI18n?: ReturnType<typeof createI18n> }

export function installBackofficeI18n() {
  const nuxtApp = useNuxtApp() as ReturnType<typeof useNuxtApp> & WithI18n
  if (nuxtApp._backofficeI18n) return
  const locale = useSiteLocale()
  const i18n = createI18n({
    legacy: false,
    locale: locale.value,
    fallbackLocale: 'en',
    messages: { en }
  })
  nuxtApp.vueApp.use(i18n)
  nuxtApp._backofficeI18n = i18n
  watch(locale, (code) => {
    i18n.global.locale.value = code
  })
}
