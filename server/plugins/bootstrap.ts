/**
 * Bootstrap Plugin — runs once on server start.
 *
 * Part 1 — Pristine DB (user table empty):
 *   Creates the first superadmin user via Better Auth signUpEmail,
 *   marks emailVerified = true, and sets role = 'admin'.
 *   Requires NUXT_SUPER_ADMIN_INITIAL_PASSWORD to be set.
 *
 * Part 2 — Idempotent admin role sync (always runs):
 *   For every email listed in NUXT_SUPER_ADMIN_EMAILS, finds the
 *   user record and ensures role = 'admin'. Safe to run on every
 *   restart — only updates rows whose role is not already 'admin'.
 *
 * Part 3 — Idempotent platform organisation (always runs):
 *   Ensures the platform organisation exists (default "82Brands", slug
 *   "82brands", is_platform = true) and that every listed superadmin is an
 *   owner of it. Without an organisation, sign-in has no dashboard to land on
 *   (D22). Tenants such as Senchi Retreat are separate organisations (D24).
 *
 * Environment variables:
 *   NUXT_SUPER_ADMIN_EMAILS          - comma-separated list of superadmin emails
 *   NUXT_SUPER_ADMIN_INITIAL_PASSWORD - initial password for pristine-DB bootstrap only
 *   NUXT_PLATFORM_ORG_NAME / NUXT_PLATFORM_ORG_SLUG - optional; default "82Brands" / "82brands"
 *
 * Security: Remove NUXT_SUPER_ADMIN_INITIAL_PASSWORD from env after the
 * first successful login and password change.
 */

import { and, eq, inArray } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import * as schema from '../database/schema'
import { getAdminDB } from '../utils/db-admin'
import { createBetterAuth } from '../utils/auth'

export default defineNitroPlugin(async () => {
  const raw = process.env.NUXT_SUPER_ADMIN_EMAILS || ''
  const emails = raw.split(',').map(e => e.trim().toLowerCase()).filter(Boolean)

  if (!emails.length) {
    console.log('[bootstrap] Skipped — NUXT_SUPER_ADMIN_EMAILS not set')
    return
  }

  const db = getAdminDB()
  const password = process.env.NUXT_SUPER_ADMIN_INITIAL_PASSWORD || ''

  // ── Part 1: Pristine DB bootstrap ──────────────────────────────────────────
  const [firstUser] = await db.select({ id: schema.user.id }).from(schema.user).limit(1)

  if (!firstUser) {
    if (!password) {
      console.warn('[bootstrap] Skipped Part 1 — NUXT_SUPER_ADMIN_INITIAL_PASSWORD required for pristine DB')
    } else {
      const primaryEmail = emails[0]
      const name = primaryEmail.split('@')[0] || 'Super Admin'

      try {
        const auth = createBetterAuth()
        await auth.api.signUpEmail({ body: { email: primaryEmail, password, name } })

        await db
          .update(schema.user)
          .set({ emailVerified: true, role: 'sys-admin' })
          .where(eq(schema.user.email, primaryEmail))

        console.log(`[bootstrap] Created superadmin: ${primaryEmail}`)
        console.warn('[bootstrap] ⚠  Change the initial password after first login and remove NUXT_SUPER_ADMIN_INITIAL_PASSWORD from env')
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        if (msg.toLowerCase().includes('already') || msg.toLowerCase().includes('exist')) {
          console.log(`[bootstrap] User ${primaryEmail} already exists — proceeding to role sync`)
        } else {
          console.error('[bootstrap] Failed to create superadmin:', msg)
          return
        }
      }
    }
  }

  // ── Part 2: Idempotent admin role sync ─────────────────────────────────────
  const existing = await db
    .select({ id: schema.user.id, email: schema.user.email, role: schema.user.role })
    .from(schema.user)
    .where(inArray(schema.user.email, emails))

  if (!existing.length) {
    console.log('[bootstrap] No matching users found for NUXT_SUPER_ADMIN_EMAILS — they must sign up first')
    return
  }

  const toElevate = existing.filter(u => u.role !== 'sys-admin')

  if (toElevate.length) {
    await db
      .update(schema.user)
      .set({ role: 'sys-admin' })
      .where(inArray(schema.user.id, toElevate.map(u => u.id)))

    for (const u of toElevate) {
      console.log(`[bootstrap] Elevated ${u.email} → role=sys-admin`)
    }
  } else {
    console.log(`[bootstrap] All superadmin emails already have role=sys-admin (${emails.join(', ')})`)
  }

  // ── Part 3: Platform organisation and ownership ────────────────────────────
  try {
    await ensurePlatformOrg(db, existing.map(u => u.id))
  } catch (err: unknown) {
    console.error('[bootstrap] Failed to ensure platform organisation:', err instanceof Error ? err.message : String(err))
  }
})

export async function ensurePlatformOrg(db: ReturnType<typeof getAdminDB>, userIds: string[]) {
  const slug = (process.env.NUXT_PLATFORM_ORG_SLUG || '82brands').trim().toLowerCase()
  const name = (process.env.NUXT_PLATFORM_ORG_NAME || '82Brands').trim()

  let [org] = await db
    .select({ id: schema.organization.id, isPlatform: schema.organization.isPlatform })
    .from(schema.organization)
    .where(eq(schema.organization.slug, slug))
    .limit(1)

  if (!org) {
    org = { id: uuidv7(), isPlatform: true }
    // Join history (D25): the platform organisation joins as the platform, at set-up
    await db.insert(schema.organization).values({ id: org.id, name, slug, isPlatform: true, joinedAs: 'platform', joinedVia: 'bootstrap' })
    console.log(`[bootstrap] Created platform organisation "${name}" (${slug})`)
  } else if (!org.isPlatform) {
    await db.update(schema.organization).set({ isPlatform: true }).where(eq(schema.organization.id, org.id))
  }

  for (const userId of userIds) {
    const [m] = await db
      .select({ id: schema.member.id })
      .from(schema.member)
      .where(and(eq(schema.member.organizationId, org.id), eq(schema.member.userId, userId)))
      .limit(1)
    if (!m) {
      await db.insert(schema.member).values({ id: uuidv7(), organizationId: org.id, userId, role: 'owner' })
      console.log(`[bootstrap] Added superadmin ${userId} as owner of ${slug}`)
    }
  }
}
