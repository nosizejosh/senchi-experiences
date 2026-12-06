import { fileURLToPath } from 'node:url'

// The in-app manual (#332, D91): docs/manual/*.md and the feature map are
// bundled into the server at build time (Nitro server assets) and served only
// through /api/manual, which filters by who is asking (D92). No Nuxt Content,
// so no public query endpoint and no SQLite.
const docs = fileURLToPath(new URL('../../docs', import.meta.url))

export default defineNuxtConfig({
  $meta: { name: 'manual', description: 'In-app manual for the back office and /lab' },
  nitro: {
    serverAssets: [
      { baseName: 'manual', dir: `${docs}/manual`, pattern: '*.md' },
      { baseName: 'docsmap', dir: docs, pattern: 'feature-map.md' }
    ]
  }
})
