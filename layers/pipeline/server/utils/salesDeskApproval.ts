import { and, eq, inArray } from 'drizzle-orm'
import { pipelineLead, salesCard, salesDraft, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { z } from '../../../shared/app/utils/zod'
import { trace } from '../../../activity/server/utils/trace'
import type { Kind } from '../../../rules/server/approvals/kinds'
import { isOpenLead, type LeadStage } from '../../shared/utils/pipeline'
import { draftProblem, fillNames, fillPrice, plainNumbers, PRICE_UNKNOWN, quoteStale, SALES_MESSAGE_CHARS, sameFigures, type DraftKind } from '../../shared/utils/salesDesk'
import { SALES_DESK_RULES } from '../../shared/utils/salesDeskRules'
import { priceRequest } from './salesDeskQuote'

/**
 * A sales draft in the approvals inbox (#1096, D472, D451): the words are the
 * approval's own input, so a change is kept beside what the desk wrote and a
 * yes is to exactly what was read. A yes marks it ready to copy. **Nothing
 * here sends, and nothing here may**: `one-way-doors.test.ts` holds what this
 * file reaches. It is a message to someone, so its door is `new_contact` and
 * it is only ever level 3, whatever level its rule is at.
 */
const draftInput = z.object({ draft: z.uuid(), messages: z.array(z.string().trim().min(1).max(4000)).min(1).max(3) })
const LABEL: Record<DraftKind, string> = { approach: 'First messages to', follow_up: 'A follow-up to', quote: 'A quote for' }

/** A lead as the inbox and its emails name it: an organiser is a person, so theirs is never written there */
export const leadTitle = (l: { kind: string, name: string }) => l.kind === 'organiser' ? 'an organiser' : l.name

async function read(id: string) {
  const [r] = await getAdminDB().select({ d: salesDraft, lead: pipelineLead, card: salesCard }).from(salesDraft)
    .innerJoin(pipelineLead, and(eq(pipelineLead.id, salesDraft.leadId), eq(pipelineLead.organizationId, salesDraft.organizationId)))
    .leftJoin(salesCard, eq(salesCard.leadId, salesDraft.leadId)).where(eq(salesDraft.id, id)).limit(1)
  return r ?? null
}

export const salesDraftKind: Kind = {
  label: 'A message to a lead',
  door: 'new_contact',
  fields: [{ key: 'messages', label: 'Message', unit: 'words', max: SALES_MESSAGE_CHARS, help: '[contact] and [sender] become the names when you copy, and [price] a quote\'s price.' }],
  async look(input) {
    const { draft, messages } = draftInput.parse(input)
    const nothing = (why: string) => ({ title: 'A message to a lead', will: '', now: null, nothing: why })
    const r = await read(draft)
    if (!r) return nothing('The lead isn\'t in the pipeline any more.')
    const { d, lead } = r
    if (d.status === 'dropped') return nothing('The desk wrote it again, or a newer step fell due.')
    if (d.status !== 'written') return nothing('It is ready already.')
    if (!isOpenLead(lead.stage as LeadStage)) return nothing(`The lead is ${lead.stage} now.`)
    const title = `${LABEL[d.kind]} ${leadTitle(lead)}`
    let figures = d.figures
    let asked: string | null = null
    if (d.kind === 'quote') {
      const p = await priceRequest(d.bookingId!, d.leadId)
      if ('cant' in p) return p.over ? nothing(p.cant) : { title, will: `${p.cant} Decline this one.`, now: { draft, short: true }, cant: p.cant }
      figures = p.figures
      asked = JSON.stringify(p.about)
    }
    // The words carry the price as it is now, so a yes to it as it was finds another seal
    const moved = d.kind === 'quote' && !sameFigures(figures, d.figures) ? ' The price has moved since it was drafted: this is what it is now.' : ''
    const { maxWords } = await rulesNow(SALES_DESK_RULES)
    // The words' length was checked as they were written: a shorter setting since doesn't stop one that waits
    const words = messages.map((m, i) => `${messages.length > 1 ? `Message ${i + 1}: ` : ''}${fillPrice(m, figures)}`).join('\n\n')
    const bad = draftProblem(messages, { kind: d.kind, maxWords: Math.max(maxWords, 200), lead, known: plainNumbers(d.kind, { name: lead.name, facts: r.card?.facts ?? [], nextStep: lead.nextStep, asked }) })
    if (bad) return { title, will: `${bad} Change it, or decline it.\n\n${words}`, now: { draft, figures, short: true }, cant: bad }
    return {
      title,
      will: `Approving makes it ready to copy.${moved} Nothing is sent: you copy it, here or on the lead's page, and send it yourself.\n\n${words}`,
      now: { draft, figures, card: r.card?.version ?? null }
    }
  },
  edit(input, change) {
    const was = draftInput.parse(input)
    const next = draftInput.pick({ messages: true }).safeParse(change)
    if (!next.success || next.data.messages.length !== was.messages.length) throw createError({ statusCode: 400, statusMessage: 'Send every message, none of them empty.' })
    return { ...was, messages: next.data.messages }
  },
  async act(a, by) {
    const { draft, messages } = draftInput.parse(a.input)
    const [done] = await getAdminDB().update(salesDraft).set({ status: 'ready', messages: messages.map(text => ({ text, sentAt: null })), figures: (a.now as { figures?: typeof salesDraft.$inferSelect['figures'] } | null)?.figures ?? null, readyBy: by, readyAt: new Date() })
      .where(and(eq(salesDraft.id, draft), eq(salesDraft.status, 'written'), eq(salesDraft.approvalId, a.id))).returning()
    if (!done) return { status: 'failed', result: 'It was written again meanwhile. Open the lead.' }
    await trace({ action: 'pipeline.draft_ready', level: 'platform', userId: by, subject: { type: 'pipeline_lead', id: done.leadId }, facts: { kind: done.kind, item: done.id } })
    return READY
  },
  async outcome(a) {
    const r = await read(draftInput.parse(a.input).draft)
    if (r?.d.status === 'ready' && r.d.approvalId === a.id) return READY
    return { status: 'failed', result: 'The server stopped before it was marked ready. Ask for it again on the lead\'s page.' }
  },
  async beside(list) {
    const ids = list.map(a => draftInput.safeParse(a.input).data?.draft).filter((id): id is string => !!id)
    const rows = ids.length ? await getAdminDB().select({ id: salesDraft.id, leadId: salesDraft.leadId, status: salesDraft.status, approvalId: salesDraft.approvalId, messages: salesDraft.messages }).from(salesDraft).where(inArray(salesDraft.id, ids)) : []
    return new Map(list.flatMap((a) => {
      const d = rows.find(r => r.id === (a.input as { draft?: string }).draft)
      if (!d) return []
      const link = { label: 'Open the lead', to: `/admin/82brands/system/pipeline/${d.leadId}` }
      // Written again since: the lead has other words now, and these aren't copied
      return [[a.id, d.status === 'ready' && d.approvalId === a.id ? { link, copies: d.messages.map(m => m.sentAt) } : { link, ...(a.status === 'approved' ? { note: 'It was written again since. Open the lead for the newest.' } : {}) }] as const]
    }))
  },
  async copy(a, by) {
    const r = await read(draftInput.parse(a.input).draft)
    if (!r || r.d.status !== 'ready' || r.d.approvalId !== a.id) return { cant: 'It was written again since. Open the lead for the newest.' }
    // As on the lead's page: a quote goes out at the price the engine gives now, or not at all. One already sent is what it was
    if (r.d.kind === 'quote' && !r.d.messages[0]?.sentAt) {
      const stale = quoteStale(await priceRequest(r.d.bookingId!, r.d.leadId).catch(() => PRICE_UNKNOWN), r.d.figures)
      if (stale) return { cant: stale }
    }
    const [me] = await getAdminDB().select({ name: userTable.name }).from(userTable).where(eq(userTable.id, by)).limit(1)
    const names = { contact: r.lead.contactName, sender: me?.name ?? null, organiser: r.lead.kind === 'organiser' ? r.lead.name : null }
    return r.d.messages.map(m => fillPrice(fillNames(m.text, names), r.d.figures))
  }
}
const READY = { status: 'approved' as const, result: 'Ready. Copy it, send it yourself, then say so on the lead\'s page.' }
