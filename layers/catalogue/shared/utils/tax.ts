/**
 * Taxes as settings (#549, D215, D216). Pure: the server, the guest pages and
 * the tests share these rules. Amounts are integer pesewas.
 *
 * Prices include taxes. A taxed amount P is split into the amount before
 * taxes B and each tax B × rate, with P = B × (1 + Σ rates) (Act 1151: VAT,
 * NHIL and GETFund on the same base; the tourism levy on the charge before
 * taxes, L.I. 2185). Taxes are rounded to the pesewa and any remainder goes
 * into B, so the parts always add up to P.
 */

export const TAX_KEYS = ['vat', 'nhil', 'getfund', 'tourism'] as const
export type TaxKey = typeof TAX_KEYS[number]
/** The product kinds a tax can apply to (product_kind_check) */
export const ITEM_KINDS = ['stay_night', 'day_pass', 'experience', 'meal', 'transfer', 'add_on'] as const
export type ItemKind = typeof ITEM_KINDS[number]
export const KIND_LABEL: Record<ItemKind, string> = { stay_night: 'Stays', day_pass: 'Day passes', experience: 'Experiences', meal: 'Meals', transfer: 'Transfers', add_on: 'Add-ons' }
export const WHT_KINDS = ['services', 'goods', 'works', 'exempt'] as const
export type WhtKind = typeof WHT_KINDS[number]

export interface TaxLineSetting {
  on: boolean
  /** Basis points: 1500 is 15% */
  rateBp: number
  label: string
  /** The kinds of item it applies to */
  kinds: ItemKind[]
}

export interface TaxSettings {
  lines: Record<TaxKey, TaxLineSetting>
  /** On receipts while VAT is on: 82Brands' TIN or VAT registration number */
  vatNumber: string
  /** What guests see (staff always see everything) */
  show: { breakdown: boolean, lines: Record<TaxKey, boolean>, kinds: Record<ItemKind, boolean>, /** Receipts itemise every tax, whatever the page shows (a receipt is the tax record) */ receiptsAll: boolean }
  giftCards: { taxAt: 'spend' | 'sale', saleKind: ItemKind }
  withholding: {
    on: boolean
    /** Basis points */
    servicesBp: number
    goodsBp: number
    worksBp: number
    individualsBp: number
    /** A year's payments to one payee above this are withheld on (GRA: GH₵2,000) */
    thresholdPesewas: number
    /** Partner organisation id → what they supply; anyone not listed supplies services */
    partners: Record<string, WhtKind>
  }
}

const ALL_KINDS = [...ITEM_KINDS]

/** Today's Ghana rates (17 Dec 2026), all off until the accountant confirms (D215, D216) */
export const DEFAULT_TAX_SETTINGS: TaxSettings = {
  lines: {
    vat: { on: false, rateBp: 1500, label: 'VAT', kinds: ALL_KINDS },
    nhil: { on: false, rateBp: 250, label: 'NHIL', kinds: ALL_KINDS },
    getfund: { on: false, rateBp: 250, label: 'GETFund levy', kinds: ALL_KINDS },
    tourism: { on: false, rateBp: 100, label: 'Tourism levy', kinds: ['stay_night', 'day_pass', 'experience', 'meal'] }
  },
  vatNumber: '',
  show: {
    breakdown: true,
    lines: { vat: true, nhil: true, getfund: true, tourism: true },
    kinds: { stay_night: true, day_pass: true, experience: true, meal: true, transfer: true, add_on: true },
    receiptsAll: true
  },
  giftCards: { taxAt: 'spend', saleKind: 'experience' },
  withholding: { on: false, servicesBp: 750, goodsBp: 300, worksBp: 500, individualsBp: 750, thresholdPesewas: 200000, partners: {} }
}

function known<T extends object>(defaults: T, given: unknown): T {
  const g = (given && typeof given === 'object' && !Array.isArray(given) ? given : {}) as Record<string, unknown>
  const out = { ...defaults } as Record<string, unknown>
  for (const k of Object.keys(defaults)) if (k in g) out[k] = g[k]
  return out as T
}

/** Stored (or sent) settings over the first values; unknown keys dropped */
export function taxWithDefaults(stored: unknown): TaxSettings {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>
  const d = DEFAULT_TAX_SETTINGS
  const lines = (s.lines ?? {}) as Record<string, unknown>
  const show = (s.show ?? {}) as Record<string, unknown>
  return {
    lines: Object.fromEntries(TAX_KEYS.map(k => [k, known(d.lines[k], lines[k])])) as TaxSettings['lines'],
    vatNumber: typeof s.vatNumber === 'string' ? s.vatNumber : d.vatNumber,
    show: {
      breakdown: typeof show.breakdown === 'boolean' ? show.breakdown : d.show.breakdown,
      lines: known(d.show.lines, show.lines),
      kinds: known(d.show.kinds, show.kinds),
      receiptsAll: typeof show.receiptsAll === 'boolean' ? show.receiptsAll : d.show.receiptsAll
    },
    giftCards: known(d.giftCards, s.giftCards),
    withholding: known(d.withholding, s.withholding)
  }
}

export interface TaxProblem { field: string, message: string }
const isBool = (v: unknown) => typeof v === 'boolean'
const bp = (v: unknown, max: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max

/** What's wrong with the settings, in words; empty when they can be saved */
export function taxProblems(s: TaxSettings): TaxProblem[] {
  const out: TaxProblem[] = []
  for (const k of TAX_KEYS) {
    const l = s.lines[k]
    if (!isBool(l.on)) out.push({ field: `lines.${k}.on`, message: 'On or off' })
    if (!bp(l.rateBp, 5000)) out.push({ field: `lines.${k}.rateBp`, message: 'A rate from 0% to 50%, to two decimal places' })
    if (typeof l.label !== 'string' || !l.label.trim() || l.label.length > 40) out.push({ field: `lines.${k}.label`, message: 'A name of 1 to 40 characters' })
    if (!Array.isArray(l.kinds) || l.kinds.some(x => !ITEM_KINDS.includes(x)) || new Set(l.kinds).size !== l.kinds.length) out.push({ field: `lines.${k}.kinds`, message: 'Kinds of item from the list, each once' })
    if (!isBool(s.show.lines[k])) out.push({ field: `show.lines.${k}`, message: 'Shown or hidden' })
  }
  const total = TAX_KEYS.reduce((n, k) => n + (s.lines[k].on ? s.lines[k].rateBp : 0), 0)
  if (total > 5000) out.push({ field: 'lines', message: 'Taxes switched on add up to more than 50%' })
  if (s.lines.vat.on && !/^[A-Z0-9-]{6,20}$/.test(s.vatNumber)) out.push({ field: 'vatNumber', message: 'VAT on needs 82Brands\' TIN or VAT number for receipts (6 to 20 letters and digits)' })
  if (typeof s.vatNumber !== 'string' || (s.vatNumber && !/^[A-Z0-9-]{6,20}$/.test(s.vatNumber))) out.push({ field: 'vatNumber', message: 'Capital letters, digits and dashes, 6 to 20' })
  if (!isBool(s.show.breakdown)) out.push({ field: 'show.breakdown', message: 'Shown or hidden' })
  if (!isBool(s.show.receiptsAll)) out.push({ field: 'show.receiptsAll', message: 'On or off' })
  for (const k of ITEM_KINDS) if (!isBool(s.show.kinds[k])) out.push({ field: `show.kinds.${k}`, message: 'Shown or hidden' })
  if (!['spend', 'sale'].includes(s.giftCards.taxAt)) out.push({ field: 'giftCards.taxAt', message: 'When it is spent, or at the sale' })
  if (!ITEM_KINDS.includes(s.giftCards.saleKind)) out.push({ field: 'giftCards.saleKind', message: 'A kind of item from the list' })
  const w = s.withholding
  if (!isBool(w.on)) out.push({ field: 'withholding.on', message: 'On or off' })
  for (const f of ['servicesBp', 'goodsBp', 'worksBp', 'individualsBp'] as const) if (!bp(w[f], 3000)) out.push({ field: `withholding.${f}`, message: 'A rate from 0% to 30%, to two decimal places' })
  if (!Number.isInteger(w.thresholdPesewas) || w.thresholdPesewas < 0 || w.thresholdPesewas > 100_000_000 || w.thresholdPesewas % 100 !== 0) out.push({ field: 'withholding.thresholdPesewas', message: 'Whole cedis, GH₵0 to GH₵1,000,000' })
  if (!w.partners || typeof w.partners !== 'object' || Array.isArray(w.partners) || Object.entries(w.partners).some(([id, v]) => !/^[0-9a-f-]{36}$/.test(id) || !WHT_KINDS.includes(v))) out.push({ field: 'withholding.partners', message: 'Each partner as services, goods, works or exempt' })
  return out
}

/** The fields that changed, for the review and the history */
export function taxDiff(before: TaxSettings, after: TaxSettings) {
  const out: Array<{ field: string, before: unknown, after: unknown }> = []
  const walk = (a: unknown, b: unknown, path: string) => {
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], path ? `${path}.${k}` : k)
    }
    else if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ field: path, before: a ?? null, after: b ?? null })
  }
  walk(before, after, '')
  return out
}

// ---------------------------------------------------------------------------
// Splitting a price
// ---------------------------------------------------------------------------

export interface TaxPart { key: TaxKey, label: string, rateBp: number, amountPesewas: number }
export interface TaxSplit { grossPesewas: number, netPesewas: number, taxes: TaxPart[] }

/** The taxes switched on for a kind of item, in order */
export function taxesFor(kind: string | null | undefined, s: TaxSettings): Array<{ key: TaxKey, label: string, rateBp: number }> {
  return TAX_KEYS.filter(k => s.lines[k].on && s.lines[k].rateBp > 0 && (kind ? s.lines[k].kinds.includes(kind as ItemKind) : false))
    .map(k => ({ key: k, label: s.lines[k].label, rateBp: s.lines[k].rateBp }))
}

/** A price that includes taxes, split into the amount before taxes and each tax; the parts add up to the price */
export function splitInclusive(grossPesewas: number, taxes: Array<{ key: TaxKey, label: string, rateBp: number }>): TaxSplit {
  const gross = Math.max(0, Math.round(grossPesewas))
  const sum = taxes.reduce((n, t) => n + t.rateBp, 0)
  if (!sum || !gross) return { grossPesewas: gross, netPesewas: gross, taxes: [] }
  const base = gross * 10000 / (10000 + sum)
  const parts = taxes.map(t => ({ ...t, amountPesewas: Math.round(base * t.rateBp / 10000) }))
  const taxTotal = parts.reduce((n, p) => n + p.amountPesewas, 0)
  return { grossPesewas: gross, netPesewas: gross - taxTotal, taxes: parts }
}

export interface TaxedLine { kind: string | null, amountPesewas: number | null }
export interface LineTax extends TaxSplit { index: number, kind: string | null }
export interface TaxBreakdown {
  /** What the guest pays: the lines, less money off */
  totalPesewas: number
  /** The total, less every tax */
  netPesewas: number
  /** Each tax over the whole booking */
  taxes: TaxPart[]
  /** Each line after its share of the money off, with its own taxes */
  lines: LineTax[]
}

/**
 * The taxes in a quote or booking (D215): money off is shared across the
 * lines by their amounts (the last line takes the remainder), then each line
 * is split by the taxes on its kind. Unpriced lines carry nothing.
 */
export function taxBreakdown(lines: TaxedLine[], discountPesewas: number, s: TaxSettings): TaxBreakdown {
  const priced = lines.map((l, i) => ({ ...l, index: i })).filter(l => l.amountPesewas != null && l.amountPesewas > 0)
  const sum = priced.reduce((n, l) => n + l.amountPesewas!, 0)
  const off = Math.max(0, Math.min(sum, Math.round(discountPesewas)))
  let left = off
  const out: LineTax[] = priced.map((l, n) => {
    const share = n === priced.length - 1 ? left : Math.floor(off * l.amountPesewas! / sum)
    left -= share
    return { index: l.index, kind: l.kind, ...splitInclusive(l.amountPesewas! - share, taxesFor(l.kind, s)) }
  })
  const byKey = new Map<TaxKey, TaxPart>()
  for (const l of out) {
    for (const t of l.taxes) {
      const had = byKey.get(t.key)
      byKey.set(t.key, had ? { ...had, amountPesewas: had.amountPesewas + t.amountPesewas } : { ...t })
    }
  }
  const taxes = TAX_KEYS.filter(k => byKey.has(k)).map(k => byKey.get(k)!)
  const total = sum - off
  return { totalPesewas: total, netPesewas: total - taxes.reduce((n, t) => n + t.amountPesewas, 0), taxes, lines: out }
}

/** The total taxes in a breakdown */
export const taxTotal = (b: Pick<TaxBreakdown, 'taxes'> | null | undefined) => (b?.taxes ?? []).reduce((n, t) => n + t.amountPesewas, 0)

export interface GuestTaxes {
  /** Each tax guests may see, summed over the kinds of item they may see */
  lines: Array<{ label: string, rateBp: number, amountPesewas: number }>
  /** Some taxes in this price aren't itemised: say "Includes taxes and levies" */
  more: boolean
}

/** What guests see of a breakdown (D215): nothing when the breakdown is hidden or there are no taxes */
export function guestTaxes(b: TaxBreakdown | null | undefined, show: TaxSettings['show']): GuestTaxes | null {
  if (!b || !b.taxes.length) return null
  if (!show.breakdown) return { lines: [], more: true }
  const byKey = new Map<TaxKey, { label: string, rateBp: number, amountPesewas: number }>()
  let more = false
  for (const l of b.lines) {
    const kindShown = !l.kind || show.kinds[l.kind as ItemKind] !== false
    for (const t of l.taxes) {
      if (!kindShown || !show.lines[t.key]) {
        more = true
        continue
      }
      const had = byKey.get(t.key)
      byKey.set(t.key, had ? { ...had, amountPesewas: had.amountPesewas + t.amountPesewas } : { label: t.label, rateBp: t.rateBp, amountPesewas: t.amountPesewas })
    }
  }
  return { lines: TAX_KEYS.filter(k => byKey.has(k)).map(k => byKey.get(k)!), more }
}

/**
 * One line under a total or a share that says what it includes (#568, D225),
 * where there's no room for every tax (the planner's dock, a group member's
 * share): the taxes guests may see, summed, as a part of `ofPesewas` when that
 * is a share of the whole. `pesewas` is null when some tax isn't itemised for
 * guests, so the line says "taxes and levies" with no amount. Null when the
 * price carries no taxes.
 */
export function taxesIncluded(g: GuestTaxes | null | undefined, part?: { ofPesewas: number, totalPesewas: number | null }): { pesewas: number | null } | null {
  if (!g || (!g.lines.length && !g.more)) return null
  if (part && (!part.totalPesewas || part.totalPesewas <= 0)) return null
  if (g.more) return { pesewas: null }
  const sum = g.lines.reduce((n, l) => n + l.amountPesewas, 0)
  if (!part) return { pesewas: sum }
  return { pesewas: Math.round(sum * Math.max(0, part.ofPesewas) / part.totalPesewas!) }
}

/**
 * A part of a price's taxes (#568, D225): each line guests may see, scaled to
 * `ofPesewas` of `totalPesewas` (a refund), rounded to the pesewa, never more
 * than the whole. Null when there are none, or no total to take a part of.
 */
export function taxesPart(g: GuestTaxes | null | undefined, ofPesewas: number, totalPesewas: number | null): GuestTaxes | null {
  if (!g || (!g.lines.length && !g.more) || !totalPesewas || totalPesewas <= 0) return null
  const k = Math.max(0, Math.min(ofPesewas, totalPesewas)) / totalPesewas
  return { lines: g.lines.map(l => ({ ...l, amountPesewas: Math.round(l.amountPesewas * k) })), more: g.more }
}

/**
 * What the gift card page may know to split a card's price (#568, D215, D225):
 * the taxes on its sale kind that guests see, with their labels and rates,
 * and one rate for the rest (hidden from guests: no label, no name). Never
 * the settings themselves.
 */
export interface CardSaleRates { shown: Array<{ key: TaxKey, label: string, rateBp: number }>, otherRateBp: number }

/** The rates a card bought now is taxed at (cards taxed at the sale), as guests may see them; null while cards are taxed when spent or none apply */
export function cardSaleRates(s: Pick<TaxSettings, 'lines' | 'show' | 'giftCards'>): CardSaleRates | null {
  if (s.giftCards.taxAt !== 'sale') return null
  const taxes = taxesFor(s.giftCards.saleKind, s as TaxSettings)
  if (!taxes.length) return null
  const kindShown = s.show.breakdown && s.show.kinds[s.giftCards.saleKind] !== false
  const shown = kindShown ? taxes.filter(t => s.show.lines[t.key]) : []
  return { shown, otherRateBp: taxes.filter(t => !shown.includes(t)).reduce((n, t) => n + t.rateBp, 0) }
}

/**
 * A card's price split by those rates, as guests see it: the same lines
 * `guestTaxes()` gives the card when it is issued, since every tax is worked
 * out on the same amount before taxes, which needs only the total rate.
 */
export function cardSaleTaxes(amountPesewas: number, r: CardSaleRates | null | undefined): GuestTaxes | null {
  if (!r || !(amountPesewas > 0)) return null
  const all = [...r.shown, ...(r.otherRateBp ? [{ key: 'vat' as TaxKey, label: '', rateBp: r.otherRateBp }] : [])]
  const split = splitInclusive(amountPesewas, all)
  if (!split.taxes.length) return null
  const lines = split.taxes.slice(0, r.shown.length).map(t => ({ label: t.label, rateBp: t.rateBp, amountPesewas: t.amountPesewas }))
  return { lines, more: r.otherRateBp > 0 }
}

/**
 * What each share of a total includes (#568, D225): the total's included
 * taxes shared by each share's part, rounded, the last share taking the
 * remainder so they add up to the total's when the shares do.
 */
export function sharesIncluded(includedPesewas: number, shares: number[], totalPesewas: number): number[] {
  if (!shares.length || !(totalPesewas > 0)) return shares.map(() => 0)
  const out = shares.map(x => Math.round(includedPesewas * Math.max(0, x) / totalPesewas))
  if (shares.reduce((n, x) => n + x, 0) === totalPesewas) out[out.length - 1] = includedPesewas - out.slice(0, -1).reduce((n, x) => n + x, 0)
  return out
}

/** "15%", "2.5%" */
export const percentOf = (rateBp: number) => `${(rateBp / 100).toFixed(2).replace(/\.?0+$/, '')}%`

// ---------------------------------------------------------------------------
// Withholding (D216)
// ---------------------------------------------------------------------------

export interface Withholding { kind: WhtKind | 'individual', rateBp: number, withheldPesewas: number, paidPesewas: number }

/**
 * What's withheld from a payment to a payee (D216): nothing while
 * withholding is off, for an exempt payee, or while the year's payments to
 * them (this one included) stay at or under the threshold; otherwise the
 * payee's rate on this payment, rounded down to the pesewa.
 */
export function withholdingOn(duePesewas: number, payee: { partnerId?: string | null, individual?: boolean }, yearBeforePesewas: number, w: TaxSettings['withholding']): Withholding {
  const kind: WhtKind | 'individual' = payee.individual ? 'individual' : (payee.partnerId ? w.partners[payee.partnerId] ?? 'services' : 'services')
  const rateBp = !w.on || kind === 'exempt' ? 0 : kind === 'individual' ? w.individualsBp : kind === 'goods' ? w.goodsBp : kind === 'works' ? w.worksBp : w.servicesBp
  const due = Math.max(0, Math.round(duePesewas))
  const over = yearBeforePesewas + due > w.thresholdPesewas
  const withheld = rateBp && over ? Math.floor(due * rateBp / 10000) : 0
  return { kind, rateBp: withheld ? rateBp : 0, withheldPesewas: withheld, paidPesewas: due - withheld }
}
