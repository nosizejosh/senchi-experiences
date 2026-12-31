/**
 * What was just built starts and answers (#1108: two files that need each other
 * stopped the production build as it loaded, with every unit test green). No
 * database is needed: loading is what is tried, and the smoke test does the
 * rest. CI runs it straight after the build.
 *
 *   npm run build && node scripts/build-starts.mjs
 */
import { spawn } from 'node:child_process'
import { waitFor } from './lib/money-test.mjs'

const PORT = process.env.PORT || '3987'
let said = ''
const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production', PORT, NUXT_DATABASE_URL: 'postgresql://127.0.0.1:1/none', NUXT_BETTER_AUTH_SECRET: 'ci-stub-secret-32-chars-minimum-ok' }
})
for (const out of [server.stdout, server.stderr]) out.on('data', (d) => { said += d })
let ended = null
server.on('exit', (code) => { ended = code ?? 'a signal' })

// Any answer will do: with no database this one may say it isn't well
const answered = await waitFor(() => ended !== null ? -1 : fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(5000) }).then(r => r.status, () => 0), x => x !== 0, { ceilingMs: 30_000, everyMs: 500 })
const good = answered > 0 && ended === null
console.log(good ? `ok   the build starts and answers (${answered})` : `FAIL the build ${ended === null ? 'gave no answer in 30 seconds' : `stopped as it started (${ended})`}\n${said.trim().split('\n').slice(0, 15).join('\n')}`)
server.kill('SIGKILL')
process.exit(good ? 0 : 1)
