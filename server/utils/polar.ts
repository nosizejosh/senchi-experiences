/**
 * Polar Payment Provider Setup
 * 
 * This file configures the Better Auth Polar plugin.
 * Plan definitions are in layers/billing/server/utils/plans.ts
 * 
 * Note: This file is in server/utils (not billing layer) because it's a
 * Better Auth plugin that must be imported by server/utils/auth.ts
 */
import type { Benefit } from '@polar-sh/sdk/models/components/benefit.js'
import type { BenefitGrantWebhook } from '@polar-sh/sdk/models/components/benefitgrantwebhook.js'
import type { Checkout } from '@polar-sh/sdk/models/components/checkout.js'
import type { Customer } from '@polar-sh/sdk/models/components/customer.js'
import type { CustomerState } from '@polar-sh/sdk/models/components/customerstate.js'
import type { Order } from '@polar-sh/sdk/models/components/order.js'
import type { Organization } from '@polar-sh/sdk/models/components/organization.js'
import type { Product } from '@polar-sh/sdk/models/components/product.js'
import type { Refund } from '@polar-sh/sdk/models/components/refund.js'
import type { Subscription } from '@polar-sh/sdk/models/components/subscription.js'
import type { User as BetterAuthUser } from 'better-auth/types'
import { checkout, polar, portal, usage, webhooks } from '@polar-sh/better-auth'
import { Polar } from '@polar-sh/sdk'
import { eq } from 'drizzle-orm'
import { user as userTable, member } from '../database/schema'
import { logAuditEvent } from './auditLogger'
import { useDB } from './db'
import { runtimeConfig } from './runtimeConfig'
import { processWebhookIdempotent } from './webhookIdempotency'

const createPolarClient = () => {
  if (!runtimeConfig.polarAccessToken) {
    console.warn('Polar access token not configured')
    return null
  }
  
  return new Polar({
    accessToken: runtimeConfig.polarAccessToken,
    server: runtimeConfig.polarServer as 'sandbox' | 'production'
  })
}

export const ensurePolarCustomer = async (user: BetterAuthUser) => {
  const client = createPolarClient()
  if (!client) {
    console.warn('Polar client not available, skipping customer creation')
    return null
  }
  
  try {
    const { result: existingCustomers } = await client.customers.list({ email: user.email })
    const existingCustomer = existingCustomers.items[0]
    
    if (existingCustomer) {
      // Customer already exists
      if (existingCustomer.externalId === user.id) {
        // External ID already matches, nothing to do
        console.log(`Polar customer ${existingCustomer.id} already linked to user ${user.id}`)
        return existingCustomer
      } else if (!existingCustomer.externalId) {
        // Customer exists but has no external_id, try to set it
        try {
          await client.customers.update({
            id: existingCustomer.id,
            customerUpdate: {
              externalId: user.id
            }
          })
          console.log(`Linked existing Polar customer ${existingCustomer.id} to user ${user.id}`)
          return existingCustomer
        } catch (updateError) {
          // If update fails, just return the existing customer
          console.warn(`Could not update external_id for Polar customer ${existingCustomer.id}:`, updateError)
          return existingCustomer
        }
      } else {
        // Customer exists with a different external_id - this is a conflict
        // This can happen if user was deleted and recreated, or email was reused
        console.warn(`Polar customer ${existingCustomer.id} exists with different external_id: ${existingCustomer.externalId} vs ${user.id}`)
        // Return the existing customer anyway - Polar will handle the association
        return existingCustomer
      }
    } else {
      // No existing customer, create new one
      const customer = await client.customers.create({
        email: user.email,
        name: user.name,
        externalId: user.id
      })
      console.log(`Created new Polar customer ${customer.id} for user ${user.id}`)
      return customer
    }
  } catch (error) {
    // Fail gracefully - log but don't crash user creation
    console.error('Failed to ensure Polar customer:', {
      error: error instanceof Error ? error.message : 'Unknown error',
      userId: user.id,
      email: user.email
    })
    return null
  }
}

const addPaymentLog = async (hookType: string, data: Customer | Checkout | Benefit | BenefitGrantWebhook | Order | Organization | Product | Refund | Subscription | CustomerState) => {
  if (hookType.startsWith('checkout.')) {
    const checkout = data as Checkout
    await logAuditEvent({
      userId: checkout.customerExternalId || undefined,
      category: 'payment',
      action: `polar:${hookType}:${checkout.product?.name || 'unknown'}`,
      targetType: 'polarExternalId',
      targetId: checkout.customerExternalId || checkout.metadata.email as string,
      status: 'success'
    })
  } else if (hookType.startsWith('customer.')) {
    const customer = data as Customer
    
    // Link customer to user in database when external_id is set
    if (customer.externalId) {
      const db = await useDB()
      await db.update(userTable).set({
        polarCustomerId: customer.id
      }).where(eq(userTable.id, customer.externalId))
      console.log(`Linked Polar customer ${customer.id} to user ${customer.externalId}`)
    }
    
    await logAuditEvent({
      userId: customer.externalId || undefined,
      category: 'payment',
      action: `polar:${hookType}`,
      targetType: 'polarExternalId',
      targetId: customer.externalId || undefined,
      status: 'success'
    })
  } else if (hookType.startsWith('order.')) {
    const order = data as Order
    
    // Handle order.paid for one-time purchases (non-subscription products)
    if (hookType === 'order.paid' || hookType === 'order.updated') {
      if (order.paid && order.status === 'paid') {
        const { syncSubscriptionFromProvider } = await import('#layers/billing/server/utils/subscriptionManager')
        
        // Check for org-based purchase (referenceId in metadata) or user-based (externalId)
        const metadata = order.metadata as Record<string, unknown> | undefined
        const referenceId = (metadata?.referenceId as string) || order.customer?.externalId
        
        if (referenceId && order.product) {
          await syncSubscriptionFromProvider(referenceId, {
            provider: 'polar',
            productId: order.product.id,
            subscriptionId: order.id, // Use order ID for one-time purchases
            customerId: order.customer?.id || '',
            status: 'active', // One-time purchase = active
            periodStart: order.createdAt ? new Date(order.createdAt) : new Date(),
            periodEnd: undefined // One-time = no end date (lifetime or manual)
          })
          
          const isOrgBased = metadata?.referenceId ? 'org' : 'user'
          console.log(`Synced Polar order ${order.id} (${order.product.name}) for ${isOrgBased} ${referenceId}`)
        }
      }
    }
    
    await logAuditEvent({
      userId: order.customer?.externalId || undefined,
      category: 'payment',
      action: `polar:${hookType}:${order.product?.name || 'unknown'}`,
      targetType: 'polarExternalId',
      targetId: order.customer?.externalId || undefined,
      status: 'success'
    })
  } else if (hookType.startsWith('subscription.')) {
    const subscription = data as Subscription
    
    // Sync subscription to billing layer when created/updated
    // For org-based subscriptions, referenceId in metadata takes precedence over customer.externalId
    if ((hookType === 'subscription.created' || hookType === 'subscription.updated')) {
      const { syncSubscriptionFromProvider } = await import('#layers/billing/server/utils/subscriptionManager')
      
      // Check for org-based subscription (referenceId in metadata) or user-based (externalId)
      const metadata = subscription.metadata as Record<string, unknown> | undefined
      const referenceId = (metadata?.referenceId as string) || subscription.customer.externalId
      
      if (referenceId) {
        await syncSubscriptionFromProvider(referenceId, {
          provider: 'polar',
          productId: subscription.product.id,
          subscriptionId: subscription.id,
          customerId: subscription.customer.id,
          status: subscription.status,
          periodStart: subscription.currentPeriodStart ? new Date(subscription.currentPeriodStart) : undefined,
          periodEnd: subscription.currentPeriodEnd ? new Date(subscription.currentPeriodEnd) : undefined,
          trialStart: subscription.startedAt ? new Date(subscription.startedAt) : undefined,
          trialEnd: subscription.endedAt ? new Date(subscription.endedAt) : undefined
        })
        
        const isOrgBased = metadata?.referenceId ? 'org' : 'user'
        console.log(`Synced Polar subscription ${subscription.id} for ${isOrgBased} ${referenceId}`)
      }
    }
    
    await logAuditEvent({
      userId: subscription.customer.externalId || undefined,
      category: 'payment',
      action: `polar:${hookType}:${subscription.product.name}`,
      targetType: 'polarExternalId',
      targetId: subscription.customer.externalId || undefined,
      status: 'success'
    })
  }
}

export const setupPolar = () => {
  const client = createPolarClient()
  if (!client) {
    console.warn('Polar client not available, skipping Polar plugin setup')
    // Return a minimal plugin configuration when client is unavailable
    return polar({
      client: new Polar({ accessToken: 'dummy' }),
      createCustomerOnSignUp: false,
      use: [portal()] // Minimal required plugin
    })
  }
  
  return polar({
    client,
    // Don't create customers automatically on signup
    // Customers are created on-demand when users actually subscribe
    // This prevents unnecessary customer records for sys-admins and trial users
    createCustomerOnSignUp: false,
    use: [
      checkout({
        products: [
          {
            productId: runtimeConfig.polarProductIdProMonth,
            slug: 'pro-monthly'
          },
          {
            productId: runtimeConfig.polarProductIdProYear,
            slug: 'pro-yearly'
          }
        ],
        successUrl: '/',
        authenticatedUsersOnly: true
      }),
      portal(),
      usage(),
      webhooks({
        secret: runtimeConfig.polarWebhookSecret,
        onPayload: async (payload) => {
          // Extract event ID from payload for idempotency
          // Polar webhooks include a unique ID in the payload
          const eventId = (payload as any).id || `${payload.type}-${payload.timestamp}`
          const eventType = payload.type || 'unknown'
          
          console.log('Polar webhook received:', {
            eventId,
            type: eventType,
            timestamp: payload.timestamp
          })
          
          // Process with idempotency check to prevent duplicate processing
          const result = await processWebhookIdempotent(
            eventId,
            'polar',
            eventType,
            async () => {
              await addPaymentLog(eventType, payload.data as any)
            },
            { type: eventType, timestamp: payload.timestamp }
          )
          
          if (result.skipped) {
            console.log(`Polar webhook ${eventId} already processed, skipping`)
          }
        }
      })
    ]
  })
}
