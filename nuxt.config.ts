// https://nuxt.com/docs/api/configuration/nuxt-config
import { generateRuntimeConfig } from './server/utils/runtimeConfig'
import { resolve } from 'path'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  sourcemap: {
    server: true,
    client: true,
  },
  extends: [
    './layers/themes',
    './layers/catalogue',
    './layers/payments',
    './layers/dashboard',
    './layers/inbox',
    './layers/customers',
    './layers/settings',
    './layers/system-maintenance',
    './layers/files',
    './layers/auth'
  ],

  css: ['~/assets/css/main.css'],

  modules: [
    '@nuxt/ui',
    '@nuxtjs/i18n',
    '@vueuse/nuxt'
  ],

  vite: {
    server: {
      allowedHosts: ['.loca.lt',
      '.ngrok-free.dev', 'localhost']
    }
  },

  alias: {
    '#layers': './layers'
  },

  i18n: {
    vueI18n: '~/i18n/i18n.config.ts',
    locales: [
      { code: 'en', language: 'en-US', name: 'English' },
      { code: 'fr', language: 'fr-FR', name: 'Français' },
      { code: 'es', language: 'es-ES', name: 'Español' }
    ],
    defaultLocale: 'en',
    strategy: 'prefix_except_default',
    bundle: {
      onlyLocales: ['en', 'fr', 'es']
    }
  },

  runtimeConfig: generateRuntimeConfig(),

  future: {
    compatibilityVersion: 4
  }
})
