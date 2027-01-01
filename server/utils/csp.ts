import { createHash } from 'node:crypto'
import { maskPath } from './keyedPaths'

/**
 * Content security policy (D109, #51). Every HTML page gets a policy that
 * lists, by hash, the inline scripts that page carries (Nuxt's config,
 * the import map, the colour-mode and PWA snippets). Hashes come from the
 * final HTML, so they stay right if a page is ever cached with its headers,
 * and the page itself is not changed: no nonce attributes, no extra bytes,
 * nothing for the guest pages' speed bars to pay (D52).
 *
 * Scripts with `src` load only from our own origin; nothing runs from `eval`.
 * Styles allow inline (Vue style bindings and the guest pages' inlined CSS,
 * #252). Images and clips may come from any https host: catalogue photos are
 * links the catalogue editors enter (#193).
 */

export type CspMode = 'enforce' | 'report-only' | 'off'

export function cspMode (value = process.env.NUXT_CSP): CspMode {
  return value === 'off' || value === 'report-only' ? value : 'enforce'
}

/** Script types the browser never runs, so the policy needn't list them */
const DATA_TYPE = /^(application\/(ld\+)?json|text\/template|text\/x-template)$/i

/** sha256 of each inline script the browser would run, in page order, no repeats */
export function inlineScriptHashes (html: string): string[] {
  const out = new Set<string>()
  // Attribute values may contain ">", so quoted values are skipped as a whole
  for (const m of html.matchAll(/<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = m[1] ?? ''
    if (/\ssrc\s*=/i.test(attrs)) continue
    const type = attrs.match(/\stype\s*=\s*["']?([^"'\s>]+)/i)?.[1]
    if (type && DATA_TYPE.test(type)) continue
    // The HTML parser turns CR and CRLF into LF before the browser hashes the script
    const text = (m[2] ?? '').replace(/\r\n?/g, '\n')
    out.add(`'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`)
  }
  return [...out]
}

export function buildCsp (scriptHashes: string[], reportUri = '/api/csp-report'): string {
  return [
    `default-src 'self'`,
    `script-src 'self' ${scriptHashes.join(' ')}`.trim(),
    `script-src-attr 'none'`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' https: data: blob:`,
    `media-src 'self' https: blob:`,
    `font-src 'self' data:`,
    `connect-src 'self'`,
    `worker-src 'self'`,
    `manifest-src 'self'`,
    `frame-src 'none'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    `report-uri ${reportUri}`
  ].join('; ')
}

/**
 * The parts of Nuxt's render:html whose inline scripts are listed: what Nuxt
 * and unhead put in <head> and after the app. Never the app's markup (`body`)
 * or teleports (`bodyPrepend`), so a script that reached the rendered app is
 * refused, not approved.
 */
export function policyScripts (html: { head: string[], bodyPrepend?: string[], body?: string[], bodyAppend: string[] }): string {
  return [...html.head, ...html.bodyAppend].join('\n')
}

/** The header to send for an HTML page, or null when the policy is off. `scripts`: the page's head and after-app parts */
export function cspHeader (html: string, mode: CspMode = cspMode()): { name: string, value: string } | null {
  if (mode === 'off') return null
  return {
    name: mode === 'report-only' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy',
    value: buildCsp(inlineScriptHashes(html))
  }
}

/**
 * One log line for a browser's violation report, with nothing that could
 * identify a guest: the page's path without its query (a booking link's
 * token lives there), the directive, and the blocked source's origin only.
 */
export function cspReportLine (body: unknown): string | null {
  const raw = Array.isArray(body) ? (body[0] as { body?: unknown })?.body : (body as { 'csp-report'?: unknown })?.['csp-report']
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const pick = (...keys: string[]) => keys.map(k => r[k]).find(v => typeof v === 'string') as string | undefined
  const path = (u?: string) => { try { return u ? new URL(u).pathname : '-' } catch { return '-' } }
  const origin = (u?: string) => {
    if (!u) return '-'
    if (/^(inline|eval|wasm-eval|trusted-types-policy|trusted-types-sink)$/.test(u)) return u
    try { return new URL(u).origin } catch { return u.replace(/[^a-z-]/gi, '').slice(0, 20) || '-' }
  }
  const directive = (pick('effective-directive', 'effectiveDirective', 'violated-directive', 'violatedDirective') ?? '-').split(' ')[0]!.replace(/[^a-z-]/gi, '')
  return `[csp] ${directive} blocked=${origin(pick('blocked-uri', 'blockedURL'))} page=${maskPath(path(pick('document-uri', 'documentURL')))}`
}
