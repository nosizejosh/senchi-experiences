// Messages live in i18n/locales/*.json so they're compiled at build time and
// the message compiler stays out of the browser bundle (#239,
// bundle.dropMessageCompiler in nuxt.config.ts)
export default defineI18nConfig(() => ({
  legacy: false,
  locale: 'en',
  fallbackLocale: 'en'
}))
