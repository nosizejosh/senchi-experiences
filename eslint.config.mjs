// Lint (#85): Nuxt's recommended rules for TypeScript and Vue, without the
// stylistic (formatting) rules, plus the layer boundaries. Run `npm run lint`;
// CI runs it on every pull request (docs/code/30-quality-gates.md).
import { createConfigForNuxt } from '@nuxt/eslint-config/flat'
import * as nuxtLayers from 'eslint-plugin-nuxt-layers'

const layers = ['auth', 'booking', 'catalogue', 'concierge', 'customers', 'dashboard', 'files', 'groups', 'inbox', 'manual', 'memories', 'payments', 'settings', 'shared', 'shell', 'system-maintenance', 'testlab', 'themes', 'trails']
const inLayers = (dir) => ['app/' + dir, ...layers.map(l => `layers/${l}/app/${dir}`)]

export default createConfigForNuxt({
  features: { stylistic: false, typescript: true },
  // The app and every layer: pages and layouts may have one-word names (index.vue, guest.vue)
  dirs: {
    pages: inLayers('pages'),
    layouts: inLayers('layouts'),
    components: inLayers('components'),
    composables: inLayers('composables'),
    plugins: inLayers('plugins'),
    middleware: inLayers('middleware'),
    utils: inLayers('utils')
  }
})
  .append({
    ignores: ['.output/**', '.nuxt/**', 'node_modules/**', 'docs/**', 'coverage/**', 'public/**', '**/*.min.js']
  })
  .append({
    rules: {
      // Most `any`s are in starter code we kept; shown as warnings so new code avoids them,
      // without failing CI on old ones (#262 tracks paying them down)
      '@typescript-eslint/no-explicit-any': 'warn',
      // Vue 3 pages and components may have several root nodes; the back-office pages from the
      // starter do, and nothing here uses page transitions that would need one root
      'vue/no-multiple-template-root': 'off',
      // Removing a key from a filter or form record by name is how the admin tables work
      '@typescript-eslint/no-dynamic-delete': 'off'
    }
  })
  .append({
    // Tests import the module under test after vi.mock(...), on purpose
    files: ['tests/**'],
    rules: { 'import/first': 'off' }
  })
  .append({
    plugins: { 'nuxt-layers': nuxtLayers },
    rules: {
      'nuxt-layers/layer-boundaries': ['error', {
        root: 'layers',
        aliases: ['#layers', '@layers'],
        layers: {
          shared: [],
          auth: ['shared'],
          files: ['shared'],
          payments: ['shared'],
          '*': ['shared']
        }
      }]
    }
  })
