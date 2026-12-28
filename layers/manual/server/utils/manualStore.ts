import type { H3Event } from 'h3'
import { and, eq, isNotNull, or } from 'drizzle-orm'
import { member, organization, orgApplication, tester } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { onTheTeam } from '~~/server/utils/teamGate'
import { canRead, renderManualPage, type Audience, type ManualPage } from '../lib/manualDoc'
import { parseReleases, type Release } from '../lib/releases'
import { fillHelpFacts } from '../lib/guestHelp'
import { refreshHelpFacts } from './guestHelpStore'
import { unreleasedNotes } from '../../../shared/shared/utils/unreleased'

let cache: { pages: ManualPage[], featureMap: string, releases: Release[] } | null = null
let builtWith = ''

/** Every manual page and release, rendered once per server start (the files are part of the build) */
export async function loadManual() {
  // A fact the pages fill in from settings changed (the launch terms, #659): render them again
  const key = await refreshHelpFacts()
  if (key !== builtWith) cache = null
  if (cache && !import.meta.dev) return cache
  builtWith = key
  const store = useStorage('assets:manual')
  const files = (await store.getKeys()).filter(k => k.endsWith('.md')).sort()
  const pages: ManualPage[] = []
  for (const file of files) {
    const md = String(await store.getItem(file) ?? '')
    // Facts from code (guest help's placeholders, #334) read the same here
    pages.push(renderManualPage(file, fillHelpFacts(md), files))
  }
  pages.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug))
  const docs = useStorage('assets:docs')
  const featureMap = String(await docs.getItem('feature-map.md') ?? '')
  // What's on the test site first, one file per pull request (D379), then the releases (D93)
  const releases = [...parseReleases(await unreleasedNotes(docs)), ...parseReleases(String(await docs.getItem('releases.md') ?? ''))]
  cache = { pages, featureMap, releases }
  return cache
}

/**
 * Who is reading (D92): signed out is 401; a sys-admin reads everything; a
 * tester (any status) reads tester pages; a member of a host or partner
 * organisation reads host or partner pages; a member of a business still
 * applying to sell (#68) reads the applicant pages. Fails closed when the check
 * can't run (D27).
 */
export async function manualReaders(event: H3Event): Promise<Set<Audience>> {
  const user = await requireAuth(event)
  if (isSystemAdmin((user as { role?: string }).role)) return new Set(['sys-admin'])
  const readers = new Set<Audience>()
  try {
    const db = getAdminDB()
    const [t] = await db.select({ id: tester.id }).from(tester).where(eq(tester.userId, user.id)).limit(1)
    if (t) readers.add('tester')
    const orgs = await db.select({ isHost: organization.isHost, isPartner: organization.isPartner, applied: orgApplication.id })
      .from(member).innerJoin(organization, eq(organization.id, member.organizationId))
      .leftJoin(orgApplication, eq(orgApplication.organizationId, organization.id))
      .where(and(eq(member.userId, user.id), onTheTeam, or(eq(organization.isHost, true), eq(organization.isPartner, true), isNotNull(orgApplication.id))))
    for (const o of orgs) {
      if (o.isHost) readers.add('host')
      if (o.isPartner) readers.add('partner')
      if (o.applied && !o.isHost && !o.isPartner) readers.add('applicant')
    }
  }
  catch {
    throw createError({ statusCode: 503, statusMessage: 'Could not check your access. Please try again.' })
  }
  return readers
}

/** The pages this reader may open, in order */
export async function readableManual(event: H3Event) {
  const readers = await manualReaders(event)
  const { pages, featureMap } = await loadManual()
  const readable = pages.filter(p => canRead(p, readers))
  return { readers, pages: readable, slugs: new Set(readable.map(p => p.slug)), featureMap }
}
