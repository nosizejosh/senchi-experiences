// https://nuxt.com/docs/api/configuration/nuxt-config
import { generateRuntimeConfig } from './server/utils/runtimeConfig'
import { resolve } from 'path'
import { groupFile, GUEST_GROUPS, guestGroup, staffPreloads } from './guest-chunk'
import { pwaOff, pwaOptions } from './pwa-options'
import { siteBrand } from './layers/themes/shared/utils/siteBrand'
import VueI18nPlugin from '@intlify/unplugin-vue-i18n/vite'

// The platform's brand as the build sees it (#870, D355): the manifest and the iPhone's icon label are fixed at build time
const brand = siteBrand()
const preloads = staffPreloads()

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
    './layers/booking',
    './layers/payments',
    './layers/dashboard',
    './layers/inbox',
    './layers/customers',
    './layers/settings',
    './layers/system-maintenance',
    './layers/files',
    './layers/testlab',
    './layers/groups',
    './layers/memories',
    './layers/trails',
    './layers/gates',
    './layers/around',
    './layers/organisers',
    './layers/field',
    './layers/pipeline',
    './layers/tripdays',
    './layers/concierge',
    './layers/messaging',
    './layers/manual',
    './layers/activity',
    './layers/rules',
    './layers/ops',
    './layers/auth'
  ],

  css: ['~/assets/css/main.css'],

  modules: [
    '@nuxt/ui',
    '@vueuse/nuxt',
    '@vite-pwa/nuxt'
  ],

  // Links fetch their page's code when hovered, focused or touched, not as soon as they scroll into view (#239)
  experimental: {
    defaults: { nuxtLink: { prefetchOn: { interaction: true, visibility: false } } },
    // Adds the small client plugin behind app.viewTransition (#113)
    viewTransition: true
  },

  hooks: {
    // Nuxt UI's plugin that follows the i18n locale loads @vueuse and its locale code on every page;
    // the site is English only (D53), Nuxt UI's own default, so it does nothing here (#243)
    'app:resolve'(app) {
      app.plugins = app.plugins.filter(p => !/ui-i18n\.mjs$/.test(typeof p === 'string' ? p : p.src))
    }
  },

  // Only the Nuxt UI components the app uses get styles and theme code (#239): about half the CSS
  ui: {
    experimental: { componentDetection: true },
    // Nuxt UI's colour mode stays off (D111, D303): it followed the device's
    // setting and put its script on every page. The back office's own Light or
    // Dark choice (useBackofficeAppearance) sets the .dark class itself
    colorMode: false
  },

  // The installable guest app (#33, #96, D50): manifest, service worker and update prompt (docs/code/28-guest-app.md)
  pwa: pwaOptions,
  // The kill switch (NUXT_PWA_SELF_DESTROY=true): /sw.js removes itself from every phone that has it
  serverHandlers: pwaOff ? [{ route: '/sw.js', handler: './server/sw-self-destroy.ts' }] : [],

  app: {
    // Moving between pages (#113, D95): off here, and turned on between guest pages only by
    // app/middleware/shell-switch.global.ts; timed by the occasion's mood in main.css, and
    // skipped by Nuxt when the phone asks for less motion
    viewTransition: false,
    head: {
      link: [
        // Its key lets a page put its own in its place (usePageManifest, #980)
        { key: 'manifest', rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'apple-touch-icon', href: '/icons/apple-touch-icon.png' }
      ],
      meta: [
        { name: 'theme-color', content: '#0b7a78' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
        { name: 'apple-mobile-web-app-title', content: brand.label }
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
    // The reminders' own worker (#246, D149): never from a cache, so a change reaches phones on their next check
    '/push/sw.js': { headers: { 'cache-control': 'no-cache, no-store, must-revalidate' } },
    // The host app's own worker (#66, D311), the same way
    '/host/sw.js': { headers: { 'cache-control': 'no-cache, no-store, must-revalidate' } },
    // Scout mode's own worker (#1103, D443), the same way
    '/scout/sw.js': { headers: { 'cache-control': 'no-cache, no-store, must-revalidate' } },
    // A partner's agreement (#1105, D505): never kept by a phone or on the way
    '/sign/**': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' } },
    '/manifest.webmanifest': { headers: { 'cache-control': 'no-cache' } }
  },

  vite: {
    server: {
      allowedHosts: ['.loca.lt',
      '.ngrok-free.dev', 'localhost']
    },
    // Fewer, larger chunks on the first page (#115, #827, #1081): what guest pages share comes as four files, not five dozen
    // pieces of a kilobyte. Rolldown splits a module that several files use into a file of its own, and ignores Rollup's
    // `experimentalMinChunkSize`. The list is `guest-chunk.ts`; `docs/code/30-quality-gates.md` says how to see it
    $client: {
      plugins: [preloads.plugin],
      build: {
        modulePreload: { resolveDependencies: preloads.resolveDependencies },
        rolldownOptions: { output: { codeSplitting: { groups: Object.keys(GUEST_GROUPS).map((group, n) => ({ name: groupFile(group), priority: 10 - n, test: (id: string) => guestGroup(id) === group })) } } }
      }
    },
    // Back-office text (D58): vue-i18n runs only inside BackofficeShell, never on guest pages.
    // Messages in i18n/locales and <i18n> blocks are compiled at build time, so the
    // browser never needs the message compiler (#239).
    plugins: [
      VueI18nPlugin({
        include: [resolve(__dirname, 'i18n/locales/**')],
        compositionOnly: true,
        fullInstall: false,
        runtimeOnly: true,
        dropMessageCompiler: true,
        allowDynamic: true
      })
    ]
  },

  // vue-i18n is bundled into the server build rather than loaded from node_modules:
  // the runtime-only build the plugin points it to isn't traced into .output otherwise (D58)
  build: {
    transpile: ['vue-i18n', '@intlify/core-base', '@intlify/shared']
  },

  // useI18n() in back-office components comes straight from vue-i18n (D58)
  imports: {
    presets: [{ from: 'vue-i18n', imports: ['useI18n'] }]
  },

  alias: {
    '#layers': './layers'
  },


  runtimeConfig: generateRuntimeConfig(),

  future: {
    compatibilityVersion: 4
  }
})
