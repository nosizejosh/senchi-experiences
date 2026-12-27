import type { H3Event } from 'h3'
import type { User as BetterAuthUser } from 'better-auth/types'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { admin, jwt, openAPI, organization, twoFactor } from 'better-auth/plugins'
import { adminAc, defaultAc, userAc } from 'better-auth/plugins/admin/access'
import { ac, isScoutRole, roles } from './permissions'
import { clearScoutAreas, isPlatformOrg, refusedByTeamGate } from './teamGate'
import { checkProfileUpdate } from './profileUpdate'
import { v7 as uuidv7 } from 'uuid'
import * as schema from '../database/schema'
import { logAuditEvent } from './auditLogger'
import { trace } from '../../layers/activity/server/utils/trace'
import { afterEmailChanged, beforeChangeEmail, beforeVerifyEmail, emailChangeOf, sendChangeLink } from './changeEmail'
import { getAdminDB } from './db-admin'
import { cacheClient, resendInstance } from './drivers'
import { recipientTag, sendStatus } from './outbox'
import { runtimeConfig, isNodeServer } from './runtimeConfig'
import { slugProblem } from './orgSlug'
import { businessNameProblem, escapeText } from './plainText'
import { isGoogleSignInConfigured, isSuperAdminEmail, isTenantSignupEnabled } from './tenantSignup'
import { siteBrand } from '../../layers/themes/shared/utils/siteBrand'

// The app URL is baked into runtime config at build time. Fall back to the
// environment at start-up so a variable added after the build still applies.
const baseURL = (runtimeConfig.public.baseURL as string | undefined)
  || process.env.NUXT_APP_URL
  || process.env.BETTER_AUTH_URL
  || undefined

console.log(`Base URL is ${baseURL ?? '(not set)'}`)

export const createBetterAuth = () => betterAuth({
  baseURL,
  // localhost is trusted only in development (D27)
  trustedOrigins: [...(process.env.NODE_ENV === 'development' ? ['http://localhost:3000'] : []), ...(baseURL ? [baseURL] : [])],
  secret: runtimeConfig.betterAuthSecret,
  // IMPORTANT: Better Auth uses admin DB connection which bypasses RLS
  // This is required because auth operations (user creation, session management)
  // need full table access without row-level restrictions
  database: drizzleAdapter(
    getAdminDB(),
    {
      provider: 'pg',
      schema
    }
  ),
  advanced: {
    database: {
      generateId: () => {
        return uuidv7()
      }
    },
    ipAddress: {
      // Set on every request by server/middleware/0.client-ip.ts, replacing any
      // copy the caller sent: the same trust rules as our other limits (#359, D172)
      ipAddressHeaders: ['x-senchi-client-ip']
    }
  },
  secondaryStorage: cacheClient,
  // With secondaryStorage set, sessions otherwise live only in the cache,
  // which is in-memory without Redis: every redeploy signed everyone out.
  // Keep them in Postgres too; the cache is a read-through in front (D22).
  session: {
    storeSessionInDatabase: true
  },
  // Same for one-time values (the half-finished two-step sign-in, trusted
  // devices, email and reset tokens): consuming one from secondaryStorage needs
  // an atomic getAndDelete() our cache client doesn't have, so every code was
  // refused as "Invalid two factor cookie" (#48, D61). Postgres also keeps
  // trusted devices across redeploys.
  verification: {
    storeInDatabase: true
  },
  // Better-Auth 1.7 counts rate limits in secondaryStorage when one is set,
  // and that requires an atomic increment() our cache client doesn't have:
  // every /api/auth call failed with 500 (D21). One Railway instance, so
  // in-memory counters are correct.
  rateLimit: {
    storage: 'memory',
    // The session check and the organisation list run on every back-office
    // page, from everyone behind one office address. Better-Auth's memory
    // counter only resets after 10 quiet seconds, so any cap is reached by
    // steady use: these two reads aren't limited at all (#126, D94). Sign-in,
    // sign-up and password routes keep their limits.
    customRules: {
      '/get-session': false,
      '/organization/list': false,
      // Each one checks a password and sends an email to an address someone typed (#711, D381)
      '/change-email': { window: 3600, max: 5 }
    }
  },
  user: {
    // The email you sign in with, from Settings → Profile (#711, D381): changed only by the link sent to the
    // new address, opened signed in. Without a link nothing changes (updateEmailWithoutVerification stays off)
    changeEmail: { enabled: true }
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }) => {
      const response = await resendInstance.emails.send({
        from: `${siteBrand().name} <${runtimeConfig.public.appNotifyEmail}>`,
        to: user.email,
        subject: 'Reset your password',
        text: `Click the link to reset your password: ${url}`
      })
      await logAuditEvent({
        userId: user.id,
        category: 'email',
        action: 'reset_password',
        targetType: 'user',
        targetId: user.id,
        status: sendStatus(response),
        details: response.error?.message
      })
      if (response.error) {
        console.error(`Failed to send reset password email: ${response.error.message}`)
        throw createError({
          statusCode: 500,
          statusMessage: 'Internal Server Error'
        })
      }
    }
  },
  emailVerification: {
    // An hour, which the emails, the page and the manual say (D381)
    expiresIn: 3600,
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url, token }) => {
      // The same hook sends a change of email's link (#711), in its own words
      if (emailChangeOf(token)) {
        void sendChangeLink(user, url).catch((e: unknown) => console.error('Failed to send the change-of-email link:', e instanceof Error ? e.message : 'unknown'))
        return
      }
      const appName = siteBrand().name
      const response = await resendInstance.emails.send({
        from: `${appName} <${runtimeConfig.public.appNotifyEmail}>`,
        to: user.email,
        subject: `Verify your email address – ${appName}`,
        text: `Click the link to verify your email: ${url}`,
        html: `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"><table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 20px"><tr><td align="center"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08)"><tr><td style="padding:36px 40px 24px;border-bottom:1px solid #e4e4e7"><p style="margin:0;font-size:20px;font-weight:700;color:#09090b">${appName}</p></td></tr><tr><td style="padding:32px 40px"><h2 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#09090b">Verify your email</h2><p style="margin:0 0 24px;font-size:15px;color:#71717a;line-height:1.6">Hi ${escapeText(user.name || user.email)}, click the button below to verify your email address and activate your account.</p><a href="${url}" style="display:inline-block;background:#09090b;color:#ffffff;padding:13px 28px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:600">Verify Email Address</a><p style="margin:24px 0 0;font-size:13px;color:#a1a1aa">Or copy this link into your browser:<br><a href="${url}" style="color:#71717a;word-break:break-all">${url}</a></p></td></tr><tr><td style="padding:20px 40px;background:#fafafa;border-top:1px solid #e4e4e7"><p style="margin:0;font-size:12px;color:#a1a1aa">If you didn't create an account, you can safely ignore this email.</p></td></tr></table></td></tr></table></body></html>`
      })
      await logAuditEvent({
        userId: user.id,
        category: 'email',
        action: 'verification',
        targetType: 'user',
        targetId: user.id,
        status: sendStatus(response),
        details: response.error?.message
      })
      if (response.error) {
        console.error(`Failed to send verification email: ${response.error.message}`)
        throw createError({
          statusCode: 500,
          statusMessage: 'Internal Server Error'
        })
      }
    }
  },
  // Google only, and only when configured (D27). New Google sign-ups pass the
  // same invitation rule as email sign-up (databaseHooks.user.create.before).
  socialProviders: isGoogleSignInConfigured()
    ? {
        google: {
          clientId: process.env.NUXT_GOOGLE_CLIENT_ID!,
          clientSecret: process.env.NUXT_GOOGLE_CLIENT_SECRET!
        }
      }
    : {},
  account: {
    accountLinking: {
      enabled: true
    }
  },
  databaseHooks: {
    user: {
      update: {
        // The one place an address is changed by its owner (#711, D381): audit it and tell the old address, once, whatever the link did next
        after: async (user, ctx) => {
          const change = ctx?.path === '/verify-email' ? emailChangeOf(ctx.query?.token) : null
          if (change && change.userId === user.id && change.to.toLowerCase() === user.email.toLowerCase()) await afterEmailChanged(change, { ipAddress: ctx?.headers?.get('x-senchi-client-ip') ?? undefined, userAgent: ctx?.headers?.get('user-agent') ?? undefined })
        }
      },
      create: {
        // Single enforcement point for invitation-only sign-up (D24): covers
        // email, social and any future sign-up path, not just /sign-up/email
        before: async (user, ctx) => {
          if (isTenantSignupEnabled() || isSuperAdminEmail(user.email)) return
          // A sys-admin creating a user from System → Users
          if ((ctx as any)?.context?.session?.user?.role === 'sys-admin') return
          if (await hasPendingInvitation(user.email)) return
          return false
        },
        after: async (user, ctx) => {
          // Create organization and assign plan during signup
          // This runs even when email verification is required
          // 
          // Plan priority:
          // 1. selectedPlan from request body (Flow 2: Pre-Selected Plan from marketing site)
          // 2. DEFAULT_SIGNUP_PLAN env variable (Flow 3: Admin Override)
          // 3. 'free' as fallback (Flow 1: Default Freemium)
          
          // Create organization if company data was provided during signup
          // This uses the admin connection since user isn't authenticated yet
          let orgId: string | null = null
          
          try {
            const companyName = ctx?.body?.companyName as string | undefined
            const companySlug = ctx?.body?.companySlug as string | undefined
            
            // Self-serve tenant creation only when the switch is on (D24)
            if (companyName && companySlug && isTenantSignupEnabled()) {
              const { v7: uuidv7 } = await import('uuid')
              const adminDb = await getAdminDB()
              const { organization, member } = await import('../database/schema')
              const { startApplication } = await import('./orgApplications')
              const id = uuidv7()

              // A business that signs itself up applies to be a host (D25, #68, D291): it is
              // none until 82Brands approves its application. All or nothing; without it the
              // person names the business after signing in (/signup/business)
              await adminDb.transaction(async (tx) => {
                await tx.insert(organization).values({ id, name: companyName.trim(), slug: companySlug })
                await startApplication(tx, id)
                await tx.insert(member).values({ id: uuidv7(), organizationId: id, userId: user.id, role: 'owner' })
              })
              orgId = id

              console.log(`[databaseHooks] Created organization ${companySlug} for user ${user.id}`)
            }
          } catch (error) {
            // Log error but don't fail user creation
            console.error('[databaseHooks] Failed to create organization on user creation:', error)
          }
          
          // Skip plan assignment for users joining via org invitation.
          // Their access is covered by the inviting org's existing plan.
          // The invitation table is checked using the admin DB since the user
          // is not yet authenticated at this point in the hook.
          if (!orgId) {
            try {
              const adminDb = await getAdminDB()
              const { invitation: invitationTable } = await import('../database/schema')
              const { eq, and, gt } = await import('drizzle-orm')
              
              const pendingInvite = await adminDb
                .select({ id: invitationTable.id })
                .from(invitationTable)
                .where(and(
                  eq(invitationTable.email, user.email),
                  eq(invitationTable.status, 'pending'),
                  gt(invitationTable.expiresAt, new Date())
                ))
                .limit(1)
              
              if (pendingInvite.length > 0) {
                console.log(`[databaseHooks] Skipping plan assignment for invited user ${user.email} — org billing applies`)
                return
              }
            } catch (error) {
              console.error('[databaseHooks] Failed to check pending invitation, proceeding with plan assignment:', error)
            }
          }

        }
      }
    }
  },
  hooks: {
    // Invitation-only sign-up unless NUXT_TENANT_SIGNUP_ENABLED=true (D24)
    // (gives a clear message; the databaseHooks.user.create.before rule is the backstop)
    before: createAuthMiddleware(async (ctx) => {
      // A scout is in the organisation but not one of its people (#1102, D441): never its team list, invitations or settings
      if (ctx.path?.startsWith('/organization/')) {
        const signedIn = await getSessionFromCtx(ctx).catch(() => null)
        if (signedIn && await refusedByTeamGate(ctx, signedIn.user.id, (signedIn.session as { activeOrganizationId?: string | null }).activeOrganizationId)) throw new APIError('FORBIDDEN', { message: 'Only this organisation\'s own team can do that.' })
        return
      }
      // Settings → Profile saves the name only (#472, D175): never a photo's address (#501: POST /api/profile/photo), a name of 2 to 80 characters, trimmed
      if (ctx.path === '/update-user') {
        checkProfileUpdate(ctx.body)
        return
      }
      if (ctx.path === '/change-email') return beforeChangeEmail(ctx)
      if (ctx.path === '/verify-email') return beforeVerifyEmail(ctx)
      // Deleting a person is a one-way door (#510, D213): only System → Users → Delete may, through /api/admin/users/remove
      if (ctx.path === '/admin/remove-user') {
        throw new APIError('FORBIDDEN', { message: 'Delete a person from System → Users, which asks you to confirm' })
      }
      // An address is changed by its owner (#711, D381), never for them through the API: no password, link, notice or audit
      if (ctx.path === '/admin/update-user') {
        const data = (ctx.body?.data ?? {}) as Record<string, unknown>
        if ('email' in data || 'emailVerified' in data) throw new APIError('FORBIDDEN', { message: 'People change their own email in Settings → Profile' })
        return
      }
      // No address of one's own at sign-up either (#501): it would load in teammates' browsers
      if (ctx.path === '/sign-up/email' && ctx.body?.image != null) throw new APIError('BAD_REQUEST', { message: 'Add your photo in Settings → Profile once you\'re in' })
      if (ctx.path !== '/sign-up/email') return
      if (isTenantSignupEnabled()) {
        // The business's name and address, checked before the account is made (#68): afterwards a refusal could only be swallowed
        // Their own name goes into the email we send them: no links or markup, and nothing long
        checkProfileUpdate(ctx.body)
        const { companyName, companySlug } = (ctx.body ?? {}) as { companyName?: unknown, companySlug?: unknown }
        if (companyName == null && companySlug == null) return
        const problem = businessNameProblem(companyName) ?? (typeof companySlug === 'string' ? await slugProblem(companySlug) : 'Give your business an address.')
        if (problem) throw new APIError('BAD_REQUEST', { message: problem })
        return
      }
      const email = String(ctx.body?.email || '')
      if (isSuperAdminEmail(email)) return
      if (!(await hasPendingInvitation(email))) {
        throw new APIError('FORBIDDEN', { message: 'Accounts are by invitation only. Ask 82Brands for an invitation.' })
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      const ipAddress = ctx.getHeader('x-senchi-client-ip') || undefined
      const userAgent = ctx.getHeader('user-agent') || undefined

      let targetType
      let targetId
      if (ctx.context.session || ctx.context.newSession) {
        targetType = 'user'
        targetId = ctx.context.session?.user.id || ctx.context.newSession?.user.id
      } else if (['/sign-in/email', '/sign-up/email', 'forget-password'].includes(ctx.path)) {
        targetType = 'email'
        // A keyed tag, never the address (baseline rule 7): repeats still match, and nobody can be found by it (#729)
        targetId = ctx.body.email ? recipientTag(String(ctx.body.email)) : ''
      }
      const returned = ctx.context.returned
      if (returned && returned instanceof APIError) {
        const userId = ctx.context.newSession?.user.id
        if (ctx.path == '/callback/:id' && returned.status == 'FOUND' && userId) {
          const provider = ctx.params.id
          await logAuditEvent({
            userId,
            category: 'auth',
            action: ctx.path.replace(':id', provider),
            targetType,
            targetId,
            ipAddress,
            userAgent,
            status: 'success'
          })
        } else {
          await logAuditEvent({
            userId: ctx.context.session?.user.id,
            category: 'auth',
            action: ctx.path,
            targetType,
            targetId,
            ipAddress,
            userAgent,
            status: 'failure',
            details: returned.body?.message
          })
        }
      } else {
        // Leaving a team has no hook of its own in Better-Auth: it answers with the membership that ended
        if (ctx.path === '/organization/leave' && returned) {
          const m = returned as { userId: string, organizationId: string, role: string }
          await trace({ action: 'team.left', subject: { type: 'organization', id: m.organizationId }, userId: m.userId, facts: { role: m.role, person: m.userId } })
        }
        if (['/sign-in/email', '/sign-up/email', '/forget-password', '/reset-password', '/change-email'].includes(ctx.path)) {
          let userId: string | undefined
          if (['/sign-in/email', '/sign-up/email'].includes(ctx.path)) {
            userId = ctx.context.newSession?.user.id
          } else {
            userId = ctx.context.session?.user.id
          }
          await logAuditEvent({
            userId,
            category: 'auth',
            action: ctx.path,
            targetType,
            targetId,
            ipAddress,
            userAgent,
            status: 'success'
          })
        }
      }
    })
  },
  plugins: [
    // Auth API reference page: development only, decided at run time (D27);
    // the build-time appEnv depended on how the build was run
    ...(process.env.NODE_ENV === 'development' ? [openAPI()] : []),
    // Bootstrap gives operators role 'sys-admin' (D17); the plugin trusts
    // only 'admin' unless told otherwise (D22)
    // Platform role is 'sys-admin' only (D24). Tenant roles (owner, admin,
    // member) live on member.role in the organization plugin, not here.
    admin({
      ac: defaultAc,
      roles: { 'sys-admin': adminAc, 'user': userAc },
      adminRoles: ['sys-admin']
    }),
    // Authenticator-app codes after the password (#48, D61). Secrets and
    // backup codes are stored encrypted in two_factor. Applies to email and
    // password sign-in; money routes refuse sys-admins who haven't turned it on.
    twoFactor({
      issuer: siteBrand().short,
      // Ten single-use backup codes, shown once when it's turned on
      backupCodeOptions: { amount: 10 }
    }),
    organization({
      ac,
      roles,
      // Tenants are created by 82Brands unless self sign-up is switched on (D24)
      allowUserToCreateOrganization: async user => (user as any).role === 'sys-admin' || isTenantSignupEnabled(),
      creatorRole: 'owner',
      // Deleting an organisation cascades to its catalogue and partners: a one-way
      // door (D88). Only POST /api/org/delete remains, and it refuses hosts,
      // partners and 82Brands
      disableOrganizationDeletion: true,
      // Record how organisations created through Better-Auth joined (D25).
      // POST /api/admin/organizations then sets the kind 82Brands chose.
      organizationHooks: {
        // Someone signing up their own business (#68): a proper address, and one application at a time
        beforeCreateOrganization: async ({ organization: org, user: creator }) => {
          if ((creator as { role?: string }).role === 'sys-admin') return
          const problem = businessNameProblem(org.name) ?? await slugProblem(String(org.slug ?? ''))
          if (problem) throw new APIError('BAD_REQUEST', { message: problem })
          if (org.logo || org.metadata) throw new APIError('BAD_REQUEST', { message: 'Only a name and an address can be set here.' })
          const { openApplication } = await import('./orgApplications')
          const open = await openApplication(creator.id)
          if (open) throw new APIError('FORBIDDEN', { message: open === 'declined' ? 'We declined your last application. Write to us before you apply again.' : 'You already have a business waiting for 82Brands. Finish that application first.' })
        },
        // The same address rule when one is changed, and no invitations in the site's name from a business 82Brands hasn't approved
        beforeUpdateOrganization: async ({ organization: change, member: m }) => {
          const { orgChangeProblem } = await import('./orgApplications')
          const problem = await orgChangeProblem(m.organizationId, change)
          if (problem) throw new APIError('BAD_REQUEST', { message: problem })
        },
        beforeCreateInvitation: async ({ invitation, inviter, organization: org }) => {
          // Scouts work for the platform, and only a sys-admin invites one (System → Scouts, #1102, D441)
          if (isScoutRole(invitation.role) && !((inviter as { role?: string }).role === 'sys-admin' && await isPlatformOrg(org.id))) throw new APIError('FORBIDDEN', { message: 'Scouts are invited in System → Scouts.' })
          const { isApplying } = await import('./orgApplications')
          if (await isApplying(org.id)) throw new APIError('FORBIDDEN', { message: 'You can invite people once 82Brands approves your business.' })
        },
        // Nobody goes between the team and scouting by a change of role: their account would keep both lives
        beforeUpdateMemberRole: async ({ member: m, newRole }) => {
          if (isScoutRole(m.role) || isScoutRole(newRole)) throw new APIError('FORBIDDEN', { message: 'Scouts are looked after in System → Scouts.' })
        },
        // Who joined, left or changed role in a business's own Activity (#991, D403): by id, never the address invited
        afterCreateInvitation: async ({ invitation, organization: org, inviter }) => {
          await trace({ action: 'team.invited', subject: { type: 'organization', id: org.id }, userId: inviter.id, facts: { role: invitation.role } })
        },
        afterAcceptInvitation: async ({ member: m, organization: org, user }) => {
          await trace({ action: 'team.joined', subject: { type: 'organization', id: org.id }, userId: user.id, facts: { role: m.role, person: user.id } })
          if (isScoutRole(m.role)) await clearScoutAreas(user.id, org.id)
        },
        // Better-Auth's own page for an invitation answers here; who said no is nobody's in the team, so no one is named
        afterRejectInvitation: async ({ organization: org }) => {
          await trace({ action: 'team.invitation_declined', subject: { type: 'organization', id: org.id }, actor: { kind: 'system' } })
        },
        afterCancelInvitation: async ({ organization: org, cancelledBy }) => {
          await trace({ action: 'team.invitation_cancelled', subject: { type: 'organization', id: org.id }, userId: cancelledBy.id })
        },
        afterRemoveMember: async ({ member: m, organization: org }) => {
          await trace({ action: 'team.left', subject: { type: 'organization', id: org.id }, facts: { role: m.role, person: m.userId } })
        },
        afterUpdateMemberRole: async ({ member: m, previousRole, organization: org }) => {
          await trace({ action: 'team.role_changed', subject: { type: 'organization', id: org.id }, facts: { role: m.role, roleBefore: previousRole, person: m.userId } })
        },
        afterCreateOrganization: async ({ organization: org, user: creator }) => {
          // A business a person makes for itself is no host until its application is approved (#68, D291)
          if ((creator as { role?: string }).role !== 'sys-admin') {
            const { startApplication } = await import('./orgApplications')
            await startApplication(getAdminDB(), org.id)
            return
          }
          const { organization: orgTable } = await import('../database/schema')
          const { eq } = await import('drizzle-orm')
          await getAdminDB().update(orgTable).set({ joinedAs: 'host', joinedVia: 'platform', isHost: true, hostSince: new Date() }).where(eq(orgTable.id, org.id))
        }
      },
      membershipLimit: 100,
      sendInvitationEmail: async (data) => {
        const inviteLink = `${baseURL}/accept-invitation/${data.id}`
        const response = await resendInstance.emails.send({
          from: `${siteBrand().name} <${runtimeConfig.public.appNotifyEmail}>`,
          to: data.email,
          subject: `You've been invited to join ${data.organization.name}`,
          text: `${data.inviter.user.name} has invited you to join ${data.organization.name}. Click here to accept: ${inviteLink}`,
        html: `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"><table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 20px"><tr><td align="center"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08)"><tr><td style="padding:36px 40px 24px;border-bottom:1px solid #e4e4e7"><p style="margin:0;font-size:20px;font-weight:700;color:#09090b">${siteBrand().name}</p></td></tr><tr><td style="padding:32px 40px"><h2 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#09090b">You've been invited</h2><p style="margin:0 0 20px;font-size:15px;color:#71717a;line-height:1.6"><strong style="color:#09090b">${escapeText(data.inviter.user.name)}</strong> has invited you to join <strong style="color:#09090b">${escapeText(data.organization.name)}</strong> as a <strong style="color:#09090b">${data.role}</strong>.</p><a href="${inviteLink}" style="display:inline-block;background:#09090b;color:#ffffff;padding:13px 28px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:600">Accept Invitation</a><p style="margin:24px 0 0;font-size:13px;color:#a1a1aa">Or copy this link:<br><a href="${inviteLink}" style="color:#71717a;word-break:break-all">${inviteLink}</a></p></td></tr><tr><td style="padding:20px 40px;background:#fafafa;border-top:1px solid #e4e4e7"><p style="margin:0;font-size:12px;color:#a1a1aa">If you weren't expecting this invitation, you can ignore this email.</p></td></tr></table></td></tr></table></body></html>`
        })
        if (response.error) {
          console.error(`Failed to send invitation email: ${response.error.message}`)
        }
      }
    }),
    jwt({
      jwt: {
        expirationTime: '1h',
        definePayload: ({ user, session }) => ({
          // Standard JWT claims for RLS policies
          // sub is automatically set to user.id by Better Auth
          email: user.email,
          role: user.role || 'user',
          email_verified: user.emailVerified,
          // Include active organization ID for RLS policies
          org_id: session.activeOrganizationId || null
        })
      }
    }),
  ]
})

let _auth: ReturnType<typeof betterAuth>

// Used by npm run auth:schema only.
const isAuthSchemaCommand = process.argv.some(arg => arg.includes('server/database/schema/auth.ts'))
if (isAuthSchemaCommand) {
  _auth = createBetterAuth()
}
export const auth = _auth!

export const useServerAuth = () => {
  if (isNodeServer()) {
    if (!_auth) {
      _auth = createBetterAuth()
    }
    return _auth
  } else {
    return createBetterAuth()
  }
}

export const getAuthSession = async (event: H3Event) => {
  const headers = event.headers
  const serverAuth = useServerAuth()
  const session = await serverAuth.api.getSession({
    headers
  })
  return session
}

export const requireAuth = async (event: H3Event) => {
  const session = await getAuthSession(event)
  if (!session || !session.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
  event.context.user = session.user as BetterAuthUser
  return session.user as BetterAuthUser
}

/** A pending, unexpired invitation exists for this email (D24). */
async function hasPendingInvitation(email: string | null | undefined): Promise<boolean> {
  if (!email) return false
  const adminDb = getAdminDB()
  const { invitation: invitationTable } = await import('../database/schema')
  const { and, eq, gt, sql } = await import('drizzle-orm')
  const [pending] = await adminDb
    .select({ id: invitationTable.id })
    .from(invitationTable)
    .where(and(
      eq(sql`lower(${invitationTable.email})`, email.trim().toLowerCase()),
      eq(invitationTable.status, 'pending'),
      gt(invitationTable.expiresAt, new Date())
    ))
    .limit(1)
  return !!pending
}
