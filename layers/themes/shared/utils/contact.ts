/**
 * Guest contact checks shared by the interest form and the server (#26).
 * Ghana numbers may be typed as 024 123 4567 or +233 24 123 4567; others in
 * international form. Stored as +<country><number>.
 */
export function normalisePhone(input: string | null | undefined): string | null {
  if (!input) return null
  const raw = input.replace(/[\s().-]/g, '')
  if (/^0\d{9}$/.test(raw)) return `+233${raw.slice(1)}`
  if (/^233\d{9}$/.test(raw)) return `+${raw}`
  if (raw.startsWith('+233')) return /^\+233\d{9}$/.test(raw) ? raw : null
  if (/^\+[1-9]\d{7,14}$/.test(raw)) return raw
  return null
}

export function isEmail(input: string | null | undefined): boolean {
  return !!input && input.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input)
}

/**
 * The Ask on WhatsApp link (#189): wa.me with the page the guest is on, so
 * the person answering knows what they are looking at. The number is site
 * configuration; null when it is missing or not a phone number. Nuxt hands
 * over a setting written in digits alone as a number (#1176).
 */
export function whatsappLink(number: string | number | null | undefined, pageUrl?: string): string | null {
  const phone = normalisePhone(String(number ?? ''))
  if (!phone) return null
  const text = pageUrl ? `Hi! I have a question about this page: ${pageUrl}` : 'Hi! I have a question.'
  return `https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(text)}`
}
