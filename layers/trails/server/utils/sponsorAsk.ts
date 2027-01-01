import { z } from '../../../shared/app/utils/zod'

const id = z.string().uuid()
const words = (max: number) => z.string().max(max)
const forms = {
  sponsor: z.object({ kind: words(20), name: words(200), line: words(400).nullish(), logoUrl: words(700).nullish() }).strict(),
  switch: z.object({ on: z.boolean(), reason: words(400) }).strict(),
  putOn: z.object({ sponsor: id, hunt: id.nullable(), ticket: id.nullable(), places: z.array(words(20)).max(10), fundsPesewas: z.number().int().min(0).max(1_000_000_000) }).strict(),
  billing: z.object({ name: words(200), address: words(600).nullish(), tin: words(60).nullish() }).strict(),
  invoice: z.object({ amountPesewas: z.number().int().positive(), po: words(80).nullish(), confirm: z.literal(true) }).strict(),
  void: z.object({ number: words(30), reason: words(400) }).strict(),
  paid: z.object({ on: words(10), reference: words(200), amountPesewas: z.number().int().positive(), seen: z.literal(true) }).strict()
}

/** One of the sponsors page's forms, as sent */
export function sponsorAsk<K extends keyof typeof forms>(form: K, body: unknown): z.infer<(typeof forms)[K]> {
  const p = forms[form].safeParse(body)
  if (!p.success) throw createError({ statusCode: 400, statusMessage: form === 'paid' ? 'Say the day, the reference and the amount, and that you have seen the money' : 'Check the form' })
  return p.data as z.infer<(typeof forms)[K]>
}
/** The id in the address, or a 404 */
export function idIn(event: Parameters<typeof getRouterParam>[0]): string {
  const p = id.safeParse(getRouterParam(event, 'id'))
  if (!p.success) throw createError({ statusCode: 404, statusMessage: 'Not here' })
  return p.data
}
