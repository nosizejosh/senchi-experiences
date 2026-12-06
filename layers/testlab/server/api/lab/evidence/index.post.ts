import { readMultipartFormData } from 'h3'
import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm'
import { testEvidence, testReport } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireTester } from '../../../utils/tester'

/**
 * POST /api/lab/evidence — an active tester uploads one screenshot (#280,
 * D65): JPEG, PNG or WebP, at most 700 KB (the page shrinks photos first),
 * 60 an hour. Kept in Postgres, private to the tester and sys-admins.
 * Each upload also clears old ones: unattached after 2 days, reviewed
 * reports' after 60 days.
 */
const MAX = 716_800
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export default defineEventHandler(async (event) => {
  const { tester: me } = await requireTester(event)
  const form = await readMultipartFormData(event).catch(() => null)
  const files = (form ?? []).filter(f => f.data?.length && f.filename)
  if (files.length !== 1) throw createError({ statusCode: 400, statusMessage: 'Send one screenshot' })
  const f = files[0]!
  const mime = f.type ?? ''
  if (!TYPES.has(mime)) throw createError({ statusCode: 415, statusMessage: 'Screenshots must be JPEG, PNG or WebP' })
  if (f.data.length > MAX) throw createError({ statusCode: 413, statusMessage: 'That screenshot is too large (700 KB at most)' })
  const db = getAdminDB()
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(testEvidence)
    .where(and(eq(testEvidence.testerId, me.id), gt(testEvidence.createdAt, new Date(Date.now() - 3_600_000))))
  if (n >= 60) throw createError({ statusCode: 429, statusMessage: 'Too many screenshots this hour' })

  await db.delete(testEvidence).where(or(
    and(isNull(testEvidence.reportId), lt(testEvidence.createdAt, new Date(Date.now() - 2 * 86_400_000))),
    sql`${testEvidence.reportId} in (select ${testReport.id} from ${testReport} where ${testReport.reviewedAt} < now() - interval '60 days')`
  ))
  const [row] = await db.insert(testEvidence).values({ testerId: me.id, mime, bytes: Buffer.from(f.data), size: f.data.length }).returning({ id: testEvidence.id })
  setResponseStatus(event, 201)
  return { id: row!.id }
})
