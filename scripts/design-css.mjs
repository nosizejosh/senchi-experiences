#!/usr/bin/env node
/**
 * Design system tokens → CSS (#139, D36). Reads layers/themes/design/tokens.json
 * (a copy of the Senchi Experiences design system's tokens) and writes
 * app/assets/css/design-system.css. Run after changing the tokens:
 *
 *   node scripts/design-css.mjs
 *
 * tests/unit/themes/design-system.test.ts fails if the CSS file is out of date.
 * Modes are set with data-mode on <html> (guest, backoffice, partner); the
 * design system's own preview uses data-theme, which here already names the
 * occasion (docs/code/21).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const TOKENS_PATH = join(root, 'layers/themes/design/tokens.json')
export const CSS_PATH = join(root, 'app/assets/css/design-system.css')

export function designSystemCss(tokens) {
  const modes = tokens.color.themes.map(t => t.id)
  const first = modes[0]
  const value = (tok, mode) => typeof tok.value === 'string' ? tok.value : (tok.value[mode] ?? tok.value[first])
  const block = (selector, mode) => `${selector} {\n${tokens.color.tokens.map(t => `  --ds-${t.name}: ${value(t, mode)};`).join('\n')}\n}`
  const out = [
    `/* ${tokens.name} design system: generated from layers/themes/design/tokens.json by scripts/design-css.mjs. Do not edit. */`,
    '',
    block(`:root,\n[data-mode="${first}"]`, first),
    ...modes.slice(1).map(m => block(`[data-mode="${m}"]`, m)),
    '',
    ':root {',
    ...['spacing', 'radius', 'size'].flatMap(f => (tokens[f]?.tokens ?? []).map(t => `  --ds-${t.name}: ${t.value};`)),
    ...(tokens.shadow?.tokens ?? []).map(t => `  --ds-${t.name}: ${t.value};`),
    ...Object.entries(tokens.type.families).map(([k, v]) => `  --ds-font-${k}: ${v};`),
    '}',
    ''
  ]
  return out.join('\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(CSS_PATH, designSystemCss(JSON.parse(readFileSync(TOKENS_PATH, 'utf8'))))
  console.log(`wrote ${CSS_PATH}`)
}
