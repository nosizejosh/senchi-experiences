import type { H3Event } from 'h3'
import type { User as BetterAuthUser } from 'better-auth/types'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { admin, jwt, openAPI, organization } from 'better-auth/plugins'
import { ac, roles } from './permissions'
import { v7 as uuidv7 } from 'uuid'
import * as schema from '../database/schema'
import { logAuditEvent } from './auditLogger'
import { getAdminDB } from './db-admin'
import { cacheClient, resendInstance } from './drivers'
import { setupPolar } from './polar'
import { runtimeConfig } from './runtimeConfig'
import { setupStripe } from './stripe'

console.log(`Base URL is ${runtimeConfig.public.baseURL}`)

export const createBetterAuth = () => betterAuth({
  baseURL: runtimeConfig.public.baseURL,
  trustedOrigins: ['http://localhost:3000', runtimeConfig.public.baseURL],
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
    }
  },
  user: {
    additionalFields: {
      stripeCustomerId: {
        type: 'string',
        required: false,
        defaultValue: null
      },
      polarCustomerId: {
        type: 'string',
        required: false,
        defaultValue: null
      }
      // Future providers can be added here
      // paddleCustomerId: { type: 'string', required: false, defaultValue: null }
      // lemonCustomerId: { type: 'string', required: false, defaultValue: null }
    }
  },
  secondaryStorage: cacheClient,
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }) => {
      const response = await resendInstance.emails.send({
        from: `${runtimeConfig.public.appName} <${runtimeConfig.public.appNotifyEmail}>`,
        to: user.email,
        subject: 'Reset your password',
        text: `Click the link to reset your password: ${url}`
      })
      await logAuditEvent({
        userId: user.id,
        category: 'email',
        action: 'reset_password',
        targetType: 'email',
        targetId: user.email,
        status: response.error ? 'failure' : 'success',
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
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      const appName = runtimeConfig.public.appName
      const response = await resendInstance.emails.send({
        from: `${appName} <${runtimeConfig.public.appNotifyEmail}>`,
        to: user.email,
        subject: `Verify your email address – ${appName}`,
        text: `Click the link to verify your email: ${url}`,
        html: `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"><table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 20px"><tr><td align="center"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08)"><tr><td style="padding:36px 40px 24px;border-bottom:1px solid #e4e4e7"><p style="margin:0;font-size:20px;font-weight:700;color:#09090b">${appName}</p></td></tr><tr><td style="padding:32px 40px"><h2 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#09090b">Verify your email</h2><p style="margin:0 0 24px;font-size:15px;color:#71717a;line-height:1.6">Hi ${user.name || user.email}, click the button below to verify your email address and activate your account.</p><a href="${url}" style="display:inline-block;background:#09090b;color:#ffffff;padding:13px 28px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:600">Verify Email Address</a><p style="margin:24px 0 0;font-size:13px;color:#a1a1aa">Or copy this link into your browser:<br><a href="${url}" style="color:#71717a;word-break:break-all">${url}</a></p></td></tr><tr><td style="padding:20px 40px;background:#fafafa;border-top:1px solid #e4e4e7"><p style="margin:0;font-size:12px;color:#a1a1aa">If you didn't create an account, you can safely ignore this email.</p></td></tr></table></td></tr></table></body></html>`
      })
      await logAuditEvent({
        userId: user.id,
        category: 'email',
        action: 'verification',
        targetType: 'email',
        targetId: user.email,
        status: response.error ? 'failure' : 'success',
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
  socialProviders: {
    github: {
      clientId: runtimeConfig.githubClientId!,
      clientSecret: runtimeConfig.githubClientSecret!
    },
    google: {
      clientId: runtimeConfig.googleClientId!,
      clientSecret: runtimeConfig.googleClientSecret!
    }
  },
  account: {
    accountLinking: {
      enabled: true
    }
  },
  databaseHooks: {
    user: {
      create: {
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
            
            if (companyName && companySlug) {
              const { v7: uuidv7 } = await import('uuid')
              const adminDb = await getAdminDB()
              const { organization, member } = await import('../database/schema')
              
              orgId = uuidv7()
              
              // Create organization
              await adminDb.insert(organization).values({
                id: orgId,
                name: companyName,
                slug: companySlug
              })
              
              // Add user as owner
              await adminDb.insert(member).values({
                id: uuidv7(),
                organizationId: orgId,
                userId: user.id,
                role: 'owner'
              })
              
              console.log(`[databaseHooks] Created organization "${companyName}" (${companySlug}) for user ${user.id}`)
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

          // Assign plan to the organization (or user if no org created)
          // Billing is org-based, so plan should be assigned to org ID
          try {
            const { assignPlanToUser } = await import('#layers/billing/server/utils/subscriptionManager')
            const { getDefaultPlan, isValidPlan, getEffectiveTrialDays } = await import('#layers/billing/server/utils/plans')
            const { areTrialsEnabled } = await import('#layers/billing/server/utils/trialConfig')
            
            // Check for pre-selected plan from signup request body
            const selectedPlan = ctx?.body?.selectedPlan as string | undefined
            let planToAssign: string
            
            if (selectedPlan && isValidPlan(selectedPlan)) {
              planToAssign = selectedPlan
              console.log(`[databaseHooks] Using pre-selected plan "${planToAssign}"`)
            } else {
              planToAssign = getDefaultPlan()
              console.log(`[databaseHooks] Using default plan "${planToAssign}"`)
            }
            
            // Assign plan to organization if created, otherwise to user
            const referenceId = orgId || user.id
            
            // Check if this plan should start with a trial
            const trialDays = getEffectiveTrialDays(planToAssign)
            const shouldStartTrial = areTrialsEnabled() && trialDays > 0
            
            if (shouldStartTrial) {
              // Start with trial
              const now = new Date()
              const trialEnd = new Date(now)
              trialEnd.setDate(trialEnd.getDate() + trialDays)
              
              await assignPlanToUser(referenceId, planToAssign, {
                status: 'trialing',
                trialStart: now,
                trialEnd: trialEnd
              })
              console.log(`[databaseHooks] Started ${trialDays}-day trial for plan "${planToAssign}" on ${orgId ? 'organization' : 'user'} ${referenceId}`)
            } else {
              // No trial, assign as active
              await assignPlanToUser(referenceId, planToAssign)
              console.log(`[databaseHooks] Assigned plan "${planToAssign}" to ${orgId ? 'organization' : 'user'} ${referenceId}`)
            }
          } catch (error) {
            // Log error but don't fail user creation
            console.error('[databaseHooks] Failed to assign plan on user creation:', error)
          }
        }
      }
    }
  },
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      const ipAddress = ctx.getHeader('x-forwarded-for')
        || ctx.getHeader('remoteAddress') || undefined
      const userAgent = ctx.getHeader('user-agent') || undefined

      let targetType
      let targetId
      if (ctx.context.session || ctx.context.newSession) {
        targetType = 'user'
        targetId = ctx.context.session?.user.id || ctx.context.newSession?.user.id
      } else if (['/sign-in/email', '/sign-up/email', 'forget-password'].includes(ctx.path)) {
        targetType = 'email'
        targetId = ctx.body.email || ''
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
        if (['/sign-in/email', '/sign-up/email', '/forget-password', '/reset-password'].includes(ctx.path)) {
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
          // Plan assignment is now handled by databaseHooks.user.create.after
          // which runs immediately when user is created, even before email verification
        }
      }
    })
  },
  plugins: [
    ...(runtimeConfig.public.appEnv === 'development' ? [openAPI()] : []),
    admin(),
    organization({
      ac,
      roles,
      allowUserToCreateOrganization: true,
      creatorRole: 'owner',
      membershipLimit: 100,
      sendInvitationEmail: async (data) => {
        const inviteLink = `${runtimeConfig.public.baseURL}/accept-invitation/${data.id}`
        const response = await resendInstance.emails.send({
          from: `${runtimeConfig.public.appName} <${runtimeConfig.public.appNotifyEmail}>`,
          to: data.email,
          subject: `You've been invited to join ${data.organization.name}`,
          text: `${data.inviter.user.name} has invited you to join ${data.organization.name}. Click here to accept: ${inviteLink}`,
        html: `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"><table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 20px"><tr><td align="center"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08)"><tr><td style="padding:36px 40px 24px;border-bottom:1px solid #e4e4e7"><p style="margin:0;font-size:20px;font-weight:700;color:#09090b">${runtimeConfig.public.appName}</p></td></tr><tr><td style="padding:32px 40px"><h2 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#09090b">You've been invited</h2><p style="margin:0 0 20px;font-size:15px;color:#71717a;line-height:1.6"><strong style="color:#09090b">${data.inviter.user.name}</strong> has invited you to join <strong style="color:#09090b">${data.organization.name}</strong> as a <strong style="color:#09090b">${data.role}</strong>.</p><a href="${inviteLink}" style="display:inline-block;background:#09090b;color:#ffffff;padding:13px 28px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:600">Accept Invitation</a><p style="margin:24px 0 0;font-size:13px;color:#a1a1aa">Or copy this link:<br><a href="${inviteLink}" style="color:#71717a;word-break:break-all">${inviteLink}</a></p></td></tr><tr><td style="padding:20px 40px;background:#fafafa;border-top:1px solid #e4e4e7"><p style="margin:0;font-size:12px;color:#a1a1aa">If you weren't expecting this invitation, you can ignore this email.</p></td></tr></table></td></tr></table></body></html>`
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
    setupStripe(),
    setupPolar()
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
  if (runtimeConfig.preset == 'node-server') {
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
