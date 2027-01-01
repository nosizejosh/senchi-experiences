/**
 * For checks of businesses that sign themselves up (#68, #138): a second copy
 * of the built server with NUXT_TENANT_SIGNUP_ENABLED=true on the same
 * database, and a look at its pages. SERVER_LOG adds its log to a file;
 * SHOTS=<folder> keeps pictures.
 */
import { spawn } from 'node:child_process'
import { openSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './fresh-build.mjs'
import { person as call } from './money-test.mjs'

export async function signupServer({ main, port }) {
  const H = `http://localhost:${port}`
  // A server left on this port would answer in the new one's place (#1362)
  requireFreshBuild(H)
  const log = process.env.SERVER_LOG ? openSync(process.env.SERVER_LOG, 'a') : 'ignore'
  const server = spawn(process.execPath, ['.output/server/index.mjs'], { env: { ...process.env, NODE_ENV: 'production', PORT: port, NUXT_TENANT_SIGNUP_ENABLED: 'true' }, stdio: ['ignore', log, log === 'ignore' ? 'inherit' : log] })
  const exited = new Promise(resolve => server.once('exit', resolve))
  const up = async () => {
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch(`${H}/api/health`)).ok) return }
      catch { /* starting */ }
      await new Promise(r => setTimeout(r, 500))
    }
    throw new Error(`the server with sign-up open didn't start on ${port}`)
  }
  return {
    H,
    up,
    /** Better-Auth trusts the app's own address: requests name it as their origin */
    person: () => {
      const p = call(H)
      return Object.assign((m, path, body, ip) => p(m, path, body, ip, { origin: main }), { cookies: p.cookies })
    },
    stop: async () => {
      server.kill('SIGTERM')
      await Promise.race([exited, new Promise(r => setTimeout(r, 15_000))])
      if (server.exitCode === null) server.kill('SIGKILL')
    },
    /** Opens each [path, words, name] at phone and laptop width, signed in when `as` is given, and checks its words can be reached, its width and axe */
    look: async (pages, { check, as, ip, hide = '' }) => {
      const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome' })
      for (const width of [390, 1280]) {
        const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' })
        if (as) await ctx.request.post(`${H}/api/auth/sign-in/email`, { data: as, headers: { 'origin': main, 'x-real-ip': ip() } })
        for (const [path, words, name] of pages) {
          const page = await ctx.newPage()
          await page.goto(H + path, { waitUntil: 'networkidle' })
          // Reachable, not only present: a card squeezed to nothing still holds its words, but they can't be hit
          const seen = await page.getByText(words).first().click({ trial: true, timeout: 10_000 }).then(() => true, () => false)
          await page.mouse.move(0, 0)
          await page.waitForTimeout(400)
          const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
          const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
          if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png`, fullPage: true })
          check(seen && wide <= 0 && !violations.length, `${width}px ${name}: ${hide ? path.replace(hide, '…') : path}${seen ? '' : ` (no "${words}", on ${new URL(page.url()).pathname})`}${wide > 0 ? ` (${wide}px too wide)` : ''}${violations.length ? ` (${violations.map(v => `${v.id}: ${v.nodes[0].target.join(' ')}`).join(', ')})` : ''}`)
          await page.close()
        }
        await ctx.close()
      }
      await browser.close()
    }
  }
}
