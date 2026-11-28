/**
 * Stripe Payment Provider Setup
 * 
 * This file configures the Better Auth Stripe plugin.
 * Plan definitions are in layers/billing/server/utils/plans.ts
 * 
 * Note: This file is in server/utils (not billing layer) because it's a
 * Better Auth plugin that must be imported by server/utils/auth.ts
 */
import type { Subscription } from '@better-auth/stripe'
import type { User } from 'better-auth/types'
import { stripe } from '@better-auth/stripe'
import { eq } from 'drizzle-orm'
import Stripe from 'stripe'
import { user as userTable, member } from '../database/schema'
import { logAuditEvent } from './auditLogger'
import { useDB } from './db'
import { runtimeConfig } from './runtimeConfig'
import { getEffectiveTrialDays } from '#layers/billing/server/utils/plans'

const createStripeClient = () => {
  return new Stripe(runtimeConfig.stripeSecretKey!)
}

/**
 * Authorize reference ID for organization-based subscriptions
 * Verifies user has permission to manage the subscription for a given referenceId
 */
async function authorizeOrgSubscription(userId: string, referenceId: string): Promise<boolean> {
  // If referenceId matches user ID, it's a personal subscription - allow
  if (referenceId === userId) {
    return true
  }

  // Otherwise, referenceId is an organization ID - check membership
  const db = await useDB()
  const membership = await db.query.member.findFirst({
    where: (m, { and, eq }) => and(
      eq(m.userId, userId),
      eq(m.organizationId, referenceId)
    )
  })

  // Only owners and admins can manage org subscriptions
  return membership?.role === 'owner' || membership?.role === 'admin'
}

export const ensureStripeCustomer = async (user: User) => {
  const client = createStripeClient()

  const customers = await client.customers.list({
    email: user.email,
    limit: 1
  })

  if (customers.data.length > 0) {
    return customers.data[0]
  }

  const customer = await client.customers.create({
    email: user.email,
    name: user.name,
    metadata: {
      userId: user.id
    }
  })

  return customer
}

const getUserByStripeCustomerId = async (stripeCustomerId: string) => {
  const db = await useDB()
  const user = db.query.user.findFirst({
    where: eq(userTable.stripeCustomerId, stripeCustomerId)
  })
  return user
}

const addPaymentLog = async (action: string, subscription: Subscription) => {
  const user = await getUserByStripeCustomerId(subscription.stripeCustomerId!)
  await logAuditEvent({
    userId: user!.id,
    category: 'payment',
    action: `${action}:${subscription.plan}`,
    targetType: 'stripeCustomerId',
    targetId: subscription.stripeCustomerId,
    status: 'success'
  })
}

export const setupStripe = () => stripe({
  stripeClient: createStripeClient(),
  stripeWebhookSecret: runtimeConfig.stripeWebhookSecret,
  // Don't create customers automatically on signup (Better Auth recommended pattern)
  // Customers are created on-demand via ensureStripeCustomer() when users subscribe
  // This prevents unnecessary customer records for sys-admins and trial users
  createCustomerOnSignUp: false,
  subscription: {
    enabled: true,
    /**
     * Authorize reference ID for organization-based subscriptions
     * When referenceId is an org ID (not user ID), verify user can manage it
     */
    authorizeReference: async ({ user, referenceId }) => {
      return authorizeOrgSubscription(user.id, referenceId)
    },
    plans: [
      {
        name: 'pro-monthly',
        priceId: runtimeConfig.stripePriceIdProMonth,
        // Trial days from NUXT_TRIAL_CONFIG (0 = no trial)
        ...(getEffectiveTrialDays('pro-monthly') > 0 && {
          freeTrial: {
            days: getEffectiveTrialDays('pro-monthly'),
            onTrialStart: async (subscription) => {
              await addPaymentLog('trial_start', subscription)
            },
            onTrialEnd: async ({ subscription }) => {
              await addPaymentLog('trial_end', subscription)
            },
            onTrialExpired: async (subscription) => {
              await addPaymentLog('trial_expired', subscription)
            }
          }
        })
      },
      {
        name: 'pro-yearly',
        priceId: runtimeConfig.stripePriceIdProYear,
        // Trial days from NUXT_TRIAL_CONFIG (0 = no trial)
        ...(getEffectiveTrialDays('pro-yearly') > 0 && {
          freeTrial: {
            days: getEffectiveTrialDays('pro-yearly'),
            onTrialStart: async (subscription) => {
              await addPaymentLog('trial_start', subscription)
            },
            onTrialEnd: async ({ subscription }) => {
              await addPaymentLog('trial_end', subscription)
            },
            onTrialExpired: async (subscription) => {
              await addPaymentLog('trial_expired', subscription)
            }
          }
        })
      }
    ],
    onSubscriptionComplete: async ({ subscription }) => {
      await addPaymentLog('subscription_created', subscription)
    },
    onSubscriptionUpdate: async ({ subscription }) => {
      await addPaymentLog('subscription_updated', subscription)
    },
    onSubscriptionCancel: async ({ subscription }) => {
      await addPaymentLog('subscription_canceled', subscription)
    },
    onSubscriptionDeleted: async ({ subscription }) => {
      await addPaymentLog('subscription_deleted', subscription)
    }
  }
})
