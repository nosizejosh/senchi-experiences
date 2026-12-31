import { and, eq } from 'drizzle-orm'
import { contentItem } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { z } from '../../../shared/app/utils/zod'
import { trace } from '../../../activity/server/utils/trace'
import type { Kind } from '../../../rules/server/approvals/kinds'
import { contentProblem, contentCopies, kitLink, pictureMadeAllowed, PICTURE_MADE_WORDS, CONTENT_PARTS, postLink, type ContentWords } from '../../shared/utils/contentQueue'
import { CONTENT_QUEUE_RULES, type ContentQueueRules } from '../../shared/utils/contentQueueRules'
import { kitAsk, photoAsk, type ContentAsk } from '../lib/contentQueueWork'
import { kitNow, type KitNow } from './contentQueueKits'
import { namesOnTrip, photoNow, placeOfPhoto, type AllowedPhoto } from './contentQueuePhotos'

/**
 * The content queue's words in the approvals inbox (#1101, D512, D513, D451).
 * A yes marks them ready to copy and the picture ready to download. **Nothing
 * here posts, sends or publishes, and nothing here may**:
 * `one-way-doors.test.ts` holds what this file reaches. Its door is
 * publishing, so it is only ever level 3. The approver's yes is also to who
 * can be recognised in a guest's photo and whether AI was used: both are in
 * the words they say yes to.
 */
export type Item = typeof contentItem.$inferSelect
export interface Source { about: string, theme: string, names: string[], links: { social: string, whatsapp: string }, ask: ContentAsk, guestSaidAi: boolean, photo: AllowedPhoto | null, kit: KitNow | null }
/** This site's own address, as every link it gives out has it */
export const siteAddress = () => String(useRuntimeConfig().public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/+$/, '')
const monthOf = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** What an item stands on, read now: the photo and its permission, or the partner's product and picture. `why`: it can't be used */
export async function sourceOf(d: Item, rules: ContentQueueRules): Promise<Source | { why: string }> {
  const site = siteAddress()
  if (d.kind === 'post') {
    const p = await photoNow(d.memoryItemId!)
    if ('why' in p) return p
    const { photo } = p
    if (!pictureMadeAllowed(d.made, photo.publicOkAi)) return { why: 'Whoever added it says AI was used, and this says it wasn\'t.' }
    const [names, place] = await Promise.all([namesOnTrip(photo), placeOfPhoto(photo.stop)])
    const to = { product: place, theme: photo.themeSlug }
    return {
      about: place?.slug ?? photo.themeSlug, theme: photo.themeSlug, names, photo, kit: null, guestSaidAi: photo.publicOkAi,
      links: { social: postLink(site, to, 'social'), whatsapp: postLink(site, to, 'whatsapp') },
      ask: photoAsk({ occasion: photo.occasion ?? 'day out', month: monthOf(photo.takenAt), shows: d.shows ?? '', place }, rules)
    }
  }
  const k = await kitNow({ partnerId: d.partnerOrganizationId!, productId: d.productId!, photoId: d.photoId! })
  if ('why' in k) return k as { why: string }
  const link = kitLink(site, k.kit.partnerSlug)
  return { about: k.kit.slug, theme: '', names: [], photo: null, kit: k.kit, guestSaidAi: false, links: { social: link, whatsapp: link }, ask: kitAsk({ partner: k.kit.partner, place: k.kit, picture: k.kit.photo.alt }, rules) }
}

const contentInput = z.object({ item: z.uuid(), version: z.number().int().min(1), words: z.record(z.string(), z.string().max(4000)) })
const only = (d: Item, words: Record<string, string>): ContentWords => Object.fromEntries((CONTENT_PARTS[d.kind] as readonly string[]).map(p => [p, words[p]?.trim() ?? '']))
/** Off, nothing is approved. The words, the photo and the permission wait as they are */
const OFF = 'The content queue is switched off, so it can\'t be approved. Switch it on in System → Content queue, or decline it.'

export const contentPeopleWords = (d: Pick<Item, 'kind' | 'people' | 'peopleWhere'>) => d.kind === 'kit' ? null : d.people === 'none' ? 'nobody in the photo can be recognised' : `everyone who can be recognised in the photo has agreed in writing, a parent for a child (kept: ${d.peopleWhere})`

export const contentKind: Kind = {
  label: 'Words and a picture to publish',
  door: 'publish',
  async look(input) {
    const { item, version, words } = contentInput.parse(input)
    const nothing = (why: string) => ({ title: 'Words and a picture to publish', will: '', now: null, nothing: why })
    const [d] = await getAdminDB().select().from(contentItem).where(eq(contentItem.id, item)).limit(1)
    if (!d) return nothing('The photo was removed from its album, or the album has ended.')
    if (d.status === 'off') return nothing('It was taken out of the queue, or whoever added the photo took it back.')
    if (d.version !== version || d.status === 'writing' || d.status === 'failed') return nothing('The desk wrote it again.')
    if (d.status !== 'written') return nothing('It is ready already.')
    const rules = await rulesNow(CONTENT_QUEUE_RULES)
    const s = await sourceOf(d, rules)
    if ('why' in s) return nothing(s.why)
    const title = d.kind === 'kit' ? `A launch kit for ${s.kit!.partner}` : `A guest's photo${s.about === s.theme ? '' : ` at ${s.ask.outside[0]!.text.split('\n')[0]}`}`
    const said = contentCopies(d.kind, only(d, words), d.made, s.links).map(c => `${c.label}:\n${c.text}`).join('\n\n')
    const now = { item, version, made: d.made, people: d.people, where: d.peopleWhere, picture: d.memoryItemId ?? d.photoId, allowedAt: s.photo?.publicOkAt?.toISOString() ?? null, links: s.links }
    if (rules.switch !== 'on') return { title, will: `${OFF}\n\n${said}`, now: { ...now, short: true }, cant: OFF }
    // As long as it was when it was written, whatever the lengths are set to since
    const bad = contentProblem(d.kind, only(d, words), { rules: longest(rules), known: s.ask.known, names: s.names })
    if (bad) return { title, will: `${bad} Change it in System → Content queue, or decline it.\n\n${said}`, now: { ...now, short: true }, cant: bad }
    return {
      title,
      will: [
        `Look at the picture first, in System → Content queue. ${d.kind === 'post' ? `By approving you say that ${contentPeopleWords(d)}, and that it is "${PICTURE_MADE_WORDS[d.made]}".` : `By approving you say that the picture is "${PICTURE_MADE_WORDS[d.made]}".`}`,
        `It is then ready to download and copy. Nothing is posted or sent: ${d.kind === 'kit' ? 'you give it to the partner yourself' : 'you post it yourself'}.`,
        said
      ].join('\n\n'),
      now
    }
  },
  edit(input, change) {
    const was = contentInput.parse(input)
    const next = contentInput.pick({ words: true }).safeParse(change)
    if (!next.success || Object.keys(was.words).some(k => !next.data.words[k]?.trim())) throw createError({ statusCode: 400, statusMessage: 'Send every part, none of them empty.' })
    return { ...was, words: Object.fromEntries(Object.keys(was.words).map(k => [k, next.data.words[k]!.trim()])) }
  },
  async act(a, by) {
    const { item, version, words } = contentInput.parse(a.input)
    const [done] = await getAdminDB().update(contentItem).set({ status: 'ready', words, readyBy: by, readyAt: new Date() })
      .where(and(eq(contentItem.id, item), eq(contentItem.status, 'written'), eq(contentItem.version, version), eq(contentItem.approvalId, a.id))).returning()
    if (!done) return { status: 'failed', result: 'It was taken back or written again meanwhile. Open System → Content queue.' }
    await trace({ action: 'content.ready', level: 'platform', userId: by, subject: { type: 'content_item', id: done.id }, facts: { kind: done.kind, photo: done.memoryItemId ?? done.photoId, partner: done.partnerOrganizationId } })
    return READY
  },
  async outcome(a) {
    const [d] = await getAdminDB().select({ status: contentItem.status, approvalId: contentItem.approvalId }).from(contentItem).where(eq(contentItem.id, contentInput.parse(a.input).item)).limit(1)
    if (d?.status === 'ready' && d.approvalId === a.id) return READY
    return { status: 'failed', result: 'The server stopped before it was marked ready. Ask for it again in System → Content queue.' }
  }
}
const READY = { status: 'approved' as const, result: 'Ready. Download and copy it from System → Content queue, and publish it yourself.' }
/** The longest each part may be set to: what waits isn't refused for a length set since */
const longest = (r: ContentQueueRules): ContentQueueRules => ({ ...r, ...Object.fromEntries(CONTENT_QUEUE_RULES.fields.filter(f => f.kind === 'number' && f.key.endsWith('Words')).map(f => [f.key, (f as { max: number }).max])) })
