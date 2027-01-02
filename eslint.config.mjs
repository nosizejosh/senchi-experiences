// Lint (#85): Nuxt's recommended rules for TypeScript and Vue, without the
// stylistic (formatting) rules, plus the layer boundaries. Run `npm run lint`;
// `scripts/ready.mjs` runs it before a pull request is ready, and CI at a chain's
// tip and on releases (D522, docs/code/30-quality-gates.md).
import { createConfigForNuxt } from '@nuxt/eslint-config/flat'
import * as nuxtLayers from 'eslint-plugin-nuxt-layers'

const layers = ['activity', 'around', 'auth', 'booking', 'catalogue', 'concierge', 'customers', 'dashboard', 'field', 'files', 'gates', 'groups', 'inbox', 'manual', 'memories', 'ops', 'organisers', 'payments', 'pipeline', 'rules', 'settings', 'shared', 'shell', 'system-maintenance', 'testlab', 'themes', 'trails', 'tripdays']
const inLayers = (dir) => ['app/' + dir, ...layers.map(l => `layers/${l}/app/${dir}`)]

// `a === b === c` compares a true/false with c: two merged fixes left one in a check, which then
// failed with the app right (#837). `(a === b) === c` says it means that, so it passes
const COMPARES = ['===', '!==', '==', '!=']
const noChainedComparison = {
  meta: { type: 'problem', schema: [], messages: { chained: '`a === b === c` compares a true/false with c. Join two comparisons with &&, or put the first in brackets if you mean it.' } },
  create: context => ({
    BinaryExpression (node) {
      if (!COMPARES.includes(node.operator) || node.left.type !== 'BinaryExpression' || !COMPARES.includes(node.left.operator)) return
      if (context.sourceCode.getTokenAfter(node.left)?.value !== ')') context.report({ node, messageId: 'chained' })
    }
  })
}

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
    plugins: { senchi: { rules: { 'no-chained-comparison': noChainedComparison } } },
    rules: {
      // Most `any`s are in starter code we kept; shown as warnings so new code avoids them,
      // without failing CI on old ones (#262 tracks paying them down)
      '@typescript-eslint/no-explicit-any': 'warn',
      // Vue 3 pages and components may have several root nodes; the back-office pages from the
      // starter do, and nothing here uses page transitions that would need one root
      'vue/no-multiple-template-root': 'off',
      // Removing a key from a filter or form record by name is how the admin tables work
      '@typescript-eslint/no-dynamic-delete': 'off',
      'senchi/no-chained-comparison': 'error'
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
