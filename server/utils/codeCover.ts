/**
 * A sign-in code that WhatsApp took, for as long as it works (#715, D339): if
 * Meta says it wasn't delivered, the same code goes by text. In this server's
 * memory only, since a code is never stored: after a restart, or on another
 * copy of the server, the person asks for a new one, which comes by text.
 */
const waiting = new Map<string, { until: number, send: () => Promise<unknown> }>()

export function keepCode (id: string, minutes: number, send: () => Promise<unknown>, now = Date.now()) {
  for (const [k, v] of waiting) if (v.until <= now) waiting.delete(k)
  if (waiting.size < 5000) waiting.set(id, { until: now + minutes * 60_000, send })
}

/** Meta's word on a message that may be a code: true when it was one, texted once if it failed */
export async function settleCode (id: string, status: string, now = Date.now()): Promise<boolean> {
  const w = waiting.get(id)
  if (!w) return false
  if (status === 'sent') return true
  waiting.delete(id)
  if (status === 'failed' && w.until > now) await w.send()
  return true
}
