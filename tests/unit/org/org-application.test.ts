import { describe, expect, it, vi } from 'vitest'
import { ABOUT_MIN, applicationProblems, applicationWords, APPLICATION_WORDS, canEditApplication, KIND_WORDS, type ApplicationFields, type ApplicationStatus } from '../../../layers/shared/shared/utils/orgApplication'
import { RESERVED_SLUGS } from '../../../server/utils/orgSlug'

vi.mock('../../../server/utils/db-admin', () => ({ getAdminDB: () => ({}) }))

// #68, D291: a business that signs itself up
const full: ApplicationFields = { kind: 'host', homeArea: null, reach: null, businessType: 'registered', registrationNumber: 'BN1', about: 'x'.repeat(ABOUT_MIN), area: 'Atimpoku', contactName: 'Ama', contactPhone: '+233 24 000 0068', licence: 'have', licenceFileId: 'f1' }
const missing = (o: Partial<ApplicationFields>) => applicationProblems({ ...full, ...o }).map(p => p.field)

describe('applicationProblems', () => {
  it('finds nothing in a finished application', () => expect(applicationProblems(full)).toEqual([]))

  it('lists every empty answer, in the form\'s order', () => {
    const empty = Object.fromEntries(Object.keys(full).map(k => [k, null])) as unknown as ApplicationFields
    expect(applicationProblems(empty).map(p => p.field)).toEqual(['about', 'area', 'businessType', 'licence', 'contactName', 'contactPhone'])
  })

  it('asks for a registration number only from a registered business, and the licence only from one that has it', () => {
    expect(missing({ registrationNumber: ' ' })).toEqual(['registrationNumber'])
    expect(missing({ businessType: 'person', registrationNumber: null })).toEqual([])
    expect(missing({ licenceFileId: null })).toEqual(['licenceFileId'])
    expect(missing({ licence: 'applied', licenceFileId: null })).toEqual([])
  })

  it('counts words, not spaces, and wants a number that can be rung', () => {
    expect(missing({ about: `${'x'.repeat(ABOUT_MIN - 1)}      ` })).toEqual(['about'])
    for (const p of ['12345', 'ask Ama', '+233 24 000 0068 ext 4']) expect(missing({ contactPhone: p }), p).toEqual(['contactPhone'])
    for (const p of ['0240000068', '(024) 000-0068', '+44 20 7946 0000']) expect(missing({ contactPhone: p }), p).toEqual([])
  })
})

describe('a car owner\'s application (#1120, D530)', () => {
  const owner: ApplicationFields = { ...full, kind: 'rides', about: null, licence: null, licenceFileId: null, businessType: 'person', registrationNumber: null, area: 'Tema, Community 9', homeArea: 'Greater Accra', reach: 'anywhere' }
  const left = (o: Partial<ApplicationFields>, cars = { count: 5, unpriced: 0 }) => applicationProblems({ ...owner, ...o }, cars).map(p => p.field)
  it('asks only what a car owner needs, and for no tourism licence', () => expect(left({})).toEqual([]))
  it('names each thing that is missing, the cars last', () => {
    expect(left({ contactName: null, contactPhone: null, area: null, homeArea: null, reach: null, businessType: null }, { count: 0, unpriced: 0 })).toEqual(['contactName', 'contactPhone', 'area', 'homeArea', 'reach', 'businessType', 'cars'])
    expect(applicationProblems(owner, { count: 5, unpriced: 2 })).toEqual([{ field: 'cars', message: '2 of your cars need a price.' }])
  })
  it('never says host to them (Josh, 1 January 2027)', () => {
    for (const s of Object.keys(APPLICATION_WORDS) as ApplicationStatus[]) expect(Object.values(applicationWords('rides', s)).join(' '), s).not.toMatch(/\bhosts?\b/i)
    expect(Object.values(KIND_WORDS.rides).join(' ')).not.toMatch(/\bhosts?\b/i)
  })
  it('an application of the other kinds is asked nothing about cars', () => expect(applicationProblems(full).map(p => p.field)).toEqual([]))
})

it('can be changed only before it is sent, or once it is sent back', () => {
  const states = Object.keys(APPLICATION_WORDS) as ApplicationStatus[]
  expect(states.filter(canEditApplication)).toEqual(['draft', 'changes'])
})

it('keeps the site\'s own first path parts from being a business\'s address', async () => {
  const { readdirSync } = await import('node:fs')
  const tops = ['app/pages', ...readdirSync('layers').map(l => `layers/${l}/app/pages`)].flatMap((d) => {
    try {
      return readdirSync(d).map(f => f.replace(/\.vue$/, ''))
    }
    catch {
      return []
    }
  }).filter(n => /^[a-z][a-z0-9-]+$/.test(n) && n !== 'index')
  expect([...new Set(tops)].filter(t => !RESERVED_SLUGS.includes(t))).toEqual([])
})
