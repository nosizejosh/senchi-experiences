/**
 * Two mistakes a look at the screen caught and no check did (#764):
 * checkboxes sharing one field's id, and writing into what useFetch returned.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parse as parseTemplate } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()
const vueFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.name === 'node_modules' || e.name.startsWith('.')) return []
  const path = join(dir, e.name)
  return e.isDirectory() ? vueFiles(path) : e.name.endsWith('.vue') ? [path] : []
})
const FILES = ['app', 'layers'].flatMap(d => vueFiles(join(ROOT, d)))

interface Node { type: number, tag?: string, props?: { type: number, name: string }[], children?: Node[], loc: { start: { line: number } } }

/** Lines where a repeated UCheckbox sits in one UFormField: every box takes the field's id, so each label ticks the first */
function checkboxesSharingAField(source: string): number[] {
  const template = parse(source).descriptor.template?.content
  if (!template) return []
  const found: number[] = []
  const walk = (node: Node, inField: boolean, repeated: boolean) => {
    const element = node.type === 1
    const inside = inField || (element && node.tag === 'UFormField')
    // Only a loop inside the field shares its id: a field inside a loop is one field each
    const loops = element && !!node.props?.some(p => p.type === 7 && p.name === 'for')
    const again = node.tag === 'UFormField' ? false : repeated || (inField && loops)
    if (inside && again && node.tag === 'UCheckbox') found.push(node.loc.start.line)
    for (const child of node.children ?? []) walk(child, inside, again)
  }
  walk(parseTemplate(template) as unknown as Node, false, false)
  return found
}

/** Names holding what useFetch or useAsyncData returned: a shallow ref, so writing into its value redraws nothing */
function writesIntoFetched(source: string): string[] {
  const names = new Set<string>()
  for (const m of source.matchAll(/const\s*\{([^}]*)\}\s*=\s*(?:await\s+)?use(?:Lazy)?(?:Fetch|AsyncData)\b/g)) {
    const data = m[1]!.split(',').map(s => s.trim()).find(s => /^data\b/.test(s))
    if (data) names.add(data.split(':')[1]?.trim() ?? 'data')
  }
  for (const m of source.matchAll(/const\s+(\w+)\s*=\s*(?:await\s+)?use(?:Lazy)?(?:Fetch|AsyncData)\b/g)) names.add(`${m[1]}.data`)
  return [...names].filter(name => new RegExp(`Object\\.assign\\(\\s*${name.replace('.', '\\.')}\\.value\\b`).test(source))
}

describe('traps in pages (#764)', () => {
  it('the checkbox finder finds a repeated box in one field, and leaves the right shapes alone', () => {
    const sfc = (t: string) => `<template>${t}</template>`
    expect(checkboxesSharingAField(sfc('<UFormField><UCheckbox v-for="d in days" :key="d" /></UFormField>'))).toHaveLength(1)
    expect(checkboxesSharingAField(sfc('<UFormField><label v-for="d in days" :key="d"><UCheckbox /></label></UFormField>'))).toHaveLength(1)
    expect(checkboxesSharingAField(sfc('<UFormField v-for="d in days" :key="d"><UCheckbox /></UFormField>'))).toEqual([])
    expect(checkboxesSharingAField(sfc('<div><UCheckbox v-for="d in days" :key="d" /></div>'))).toEqual([])
  })

  it('no repeated checkbox shares one field', () => {
    const bad = FILES.flatMap(f => checkboxesSharingAField(readFileSync(f, 'utf8')).map(line => `${relative(ROOT, f)}: template line ${line}: use a fieldset with a legend, not one UFormField`))
    expect(bad).toEqual([])
  })

  it('the fetched-data finder finds a write into it, and leaves a form alone', () => {
    expect(writesIntoFetched('const { data } = await useFetch(url)\nObject.assign(data.value, x)')).toEqual(['data'])
    expect(writesIntoFetched('const { data: one, refresh } = useLazyFetch(url)\nObject.assign(one.value!, x)')).toEqual(['one'])
    expect(writesIntoFetched('const list = await useAsyncData(key, load)\nObject.assign(list.data.value, x)')).toEqual(['list.data'])
    expect(writesIntoFetched('const { data } = await useFetch(url)\nObject.assign(form, data.value)')).toEqual([])
  })

  it('no page writes into what useFetch returned', () => {
    const bad = FILES.flatMap(f => writesIntoFetched(readFileSync(f, 'utf8')).map(name => `${relative(ROOT, f)}: Object.assign(${name}.value, …) redraws nothing: give ${name}.value a new object`))
    expect(bad).toEqual([])
  })
})
