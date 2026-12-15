// Re-export zod for use in layers: Nuxt auto-imports `z` from here.
// Zod is told not to try `new Function` (its "jitless" mode): our content
// security policy forbids eval (D109), and Zod's probe for it would show as
// a violation on every form. Import `z` from here, never from 'zod' directly,
// so this runs first (tests/unit/platform/csp.test.ts checks).
import { config, z } from 'zod'

config({ jitless: true })

export { z }
