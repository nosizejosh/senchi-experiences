/**
 * A hook set after an `await` in an async composable is never run: Vue has
 * lost track of which component asked, so `useAround()` never looked again
 * (#935, #985). `<script setup>` carries that across an `await`; a `.ts`
 * composable doesn't, so its hooks go before the first one.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const HOOKS = ['onBeforeMount', 'onMounted', 'onBeforeUnmount', 'onUnmounted', 'watch', 'watchEffect']

/** `useX: onMounted comes after an await`, for every async composable in `source` */
function late(source: string): string[] {
  const found: string[] = []
  const check = (name: string, body: ts.Node) => {
    let awaited = false
    // In source order, and never into a function inside: its awaits and hooks run later
    const walk = (n: ts.Node) => {
      if (ts.isFunctionLike(n)) return
      ts.forEachChild(n, walk)
      // After its own arguments, so `await x(...)` counts from where it resumes
      if (ts.isAwaitExpression(n)) awaited = true
      else if (awaited && ts.isCallExpression(n) && ts.isIdentifier(n.expression) && HOOKS.includes(n.expression.text)) found.push(`${name}: ${n.expression.text} comes after an await`)
    }
    ts.forEachChild(body, walk)
  }
  const visit = (n: ts.Node) => {
    const fn = ts.isFunctionDeclaration(n) ? n : ts.isVariableDeclaration(n) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer)) ? n.initializer : null
    const name = (ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n)) ? n.name?.getText() : undefined
    if (fn?.body && name && /^use[A-Z]/.test(name) && ts.getCombinedModifierFlags(fn as ts.Declaration) & ts.ModifierFlags.Async) check(name, fn.body)
    ts.forEachChild(n, visit)
  }
  visit(ts.createSourceFile('composable.ts', source, ts.ScriptTarget.Latest, true))
  return found
}

const root = resolve(__dirname, '../../..')
const folders = ['app', ...readdirSync(join(root, 'layers')).map(l => `layers/${l}/app`)]
const composables = folders.flatMap((f) => {
  try {
    return readdirSync(join(root, f, 'composables'), { recursive: true }).map(String).filter(n => n.endsWith('.ts')).map(n => join(root, f, 'composables', n))
  }
  catch { return [] }
})

describe('no hook after an await in an async composable (#985)', () => {
  it('reads every layer\'s composables', () => {
    expect(composables.map(f => relative(root, f).replace(/\\/g, '/'))).toContain('layers/around/app/composables/useAround.ts')
  })

  it('finds a hook or a watch after an await', () => {
    expect(late('export async function useX() { await load(); onMounted(() => {}); watch(a, b) }')).toEqual(['useX: onMounted comes after an await', 'useX: watch comes after an await'])
    expect(late('export const useY = async () => { if (z) { await load() } onBeforeUnmount(stop) }')).toEqual(['useY: onBeforeUnmount comes after an await'])
  })

  it('leaves alone hooks set first, awaits inside other functions, and composables that aren\'t async', () => {
    expect(late('export async function useX() { const act = async () => { await send() }; onMounted(go); await asked }')).toEqual([])
    expect(late('export async function useX() { async function look() { await get() } watch(a, b) }')).toEqual([])
    expect(late('export function useX() { onMounted(async () => { await get() }) }')).toEqual([])
  })

  it('finds none in the code', () => {
    expect(composables.flatMap(f => late(readFileSync(f, 'utf8')).map(x => `${relative(root, f).replace(/\\/g, '/')} ${x}`))).toEqual([])
  })
})
