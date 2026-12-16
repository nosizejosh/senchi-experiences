import { fileURLToPath } from 'node:url'

// The master test plan (#484, D156): docs/test-plans/*.md are bundled into the
// server at build time (Nitro server assets), so the Test Lab reads the plans
// from the deployed files and nothing is pasted. Shown only through the
// Test Lab's own routes: sys-admins see every plan, testers their sections.
const plans = fileURLToPath(new URL('../../docs/test-plans', import.meta.url))

export default defineNuxtConfig({
  $meta: { name: 'testlab', description: 'Test Lab: paid testers, the master test plan, rounds and pay' },
  nitro: {
    serverAssets: [{ baseName: 'testplans', dir: plans, pattern: '*.md' }]
  }
})
