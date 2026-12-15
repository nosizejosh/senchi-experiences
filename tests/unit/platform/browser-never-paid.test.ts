/**
 * "The browser never marks anything paid" (CLAUDE.md, D87, #328): no file the
 * browser runs (app/ and layers/<layer>/app/) writes a paid or confirmed
 * status. Only the server moves a booking or payment there, after it has
 * verified the charge with Paystack. Comparisons (=== 'paid') are fine.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../../..')

/** Files exempt by name, each with its reason. Keep this short. */
const EXEMPT: Record<string, string> = {
  'layers/dashboard/app/components/home/HomeSales.vue': 'the starter\'s sample sales table: random rows drawn on the page, never sent'
}

// status: 'paid' · state = "confirmed" · paymentStatus: x ? 'paid' : … · paid: true · isPaid = true
const WRITE = /\b(?:status|state|paymentStatus|bookingStatus)\s*(?::|=(?!=))(?:\s*[^=,;\n][^,;\n]*)?['"`](?:paid|confirmed)['"`]|\b(?:paid|isPaid|confirmed)\s*(?::|=(?!=))\s*true\b/

export function writesPaid (source: string) {
  return source.split('\n').map((line, i) => ({ line: i + 1, text: line.trim() })).filter(l => WRITE.test(l.text))
}

function browserFiles () {
  const dirs = [join(root, 'app'), ...readdirSync(join(root, 'layers')).map(l => join(root, 'layers', l, 'app'))]
  const out: string[] = []
  const walk = (dir: string) => {
    let names: string[]
    try { names = readdirSync(dir) } catch { return }
    for (const n of names) {
      const p = join(dir, n)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(vue|ts|js|mjs)$/.test(n)) out.push(p)
    }
  }
  dirs.forEach(walk)
  return out
}

describe('the browser never marks anything paid (D87)', () => {
  it('finds the browser code', () => {
    expect(browserFiles().length).toBeGreaterThan(100)
  })

  it('no browser file writes a paid or confirmed status', () => {
    const found = browserFiles()
      .map(f => ({ file: relative(root, f).replaceAll('\\', '/'), hits: writesPaid(readFileSync(f, 'utf8')) }))
      .filter(f => f.hits.length && !EXEMPT[f.file])
      .flatMap(f => f.hits.map(h => `${f.file}:${h.line}  ${h.text}`))
    expect(found, 'Only the server marks a booking or payment paid or confirmed, after verifying with Paystack').toEqual([])
  })

  it('catches the ways a write is spelled, and lets comparisons through', () => {
    for (const bad of [
      `await $fetch('/api/x', { body: { status: 'paid' } })`,
      `booking.value.status = "confirmed"`,
      'const patch = { paymentStatus: ok ? `paid` : `failed` }',
      `payment.paid = true`,
      `state: 'confirmed',`
    ]) expect(writesPaid(bad), bad).toHaveLength(1)
    for (const ok of [
      `if (booking.status === 'paid') show()`,
      `const done = ['confirmed', 'paid'].includes(b.status)`,
      `status !== 'confirmed'`,
      `status: 'awaiting_payment'`
    ]) expect(writesPaid(ok), ok).toHaveLength(0)
  })
})
