// https://nuxt.com/docs/api/configuration/nuxt-config
import { generateRuntimeConfig } from './server/utils/runtimeConfig'
import { resolve } from 'path'
import { pwaOff, pwaOptions } from './pwa-options'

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
    '@vueuse/nuxt',
    '@vite-pwa/nuxt'
  ],

  // The installable guest app (#33, #96, D50): manifest, service worker and update prompt (docs/code/28-guest-app.md)
  pwa: pwaOptions,
  // The kill switch (NUXT_PWA_SELF_DESTROY=true): /sw.js removes itself from every phone that has it
  serverHandlers: pwaOff ? [{ route: '/sw.js', handler: './server/sw-self-destroy.ts' }] : [],

  app: {
    head: {
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'apple-touch-icon', href: '/icons/apple-touch-icon.png' }
      ],
      meta: [
        { name: 'theme-color', content: '#0b7a78' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
        { name: 'apple-mobile-web-app-title', content: 'Senchi' }
      ]
    }
  },

  // Build files are stored brotli and gzip too, and sent compressed when the browser asks (#115): about a quarter of the bytes on a phone
  nitro: {
    compressPublicAssets: { gzip: true, brotli: true }
  },

  // The service worker and manifest are never cached on the way, so an update reaches phones on their next check
  routeRules: {
    '/sw.js': { headers: { 'cache-control': 'no-cache, no-store, must-revalidate' } },
    '/manifest.webmanifest': { headers: { 'cache-control': 'no-cache' } }
  },

  vite: {
    server: {
      allowedHosts: ['.loca.lt',
      '.ngrok-free.dev', 'localhost']
    },
    // Fewer, larger chunks on the first page (#115): Rollup folds pieces under 20 KB into the chunks that use them
    build: {
      rollupOptions: { output: { experimentalMinChunkSize: 20_000 } }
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
