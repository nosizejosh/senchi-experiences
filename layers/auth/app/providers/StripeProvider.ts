import type { Customer, SubscriptionProvider, SubscriptionState } from '#layers/shared/app/types/subscription'
import type { User } from '#layers/shared/app/types/user'
import { createAuthClient } from 'better-auth/vue'
import { stripeClient } from '@better-auth/stripe/client'

/**
 * Stripe subscription interface based on Better Auth schema
 */
interface StripeSubscription {
  id: string
  plan: string
  referenceId: string
  stripeCustomerId?: string
  stripeSubscriptionId?: string
  status: string
  periodStart?: Date
  periodEnd?: Date
  cancelAtPeriodEnd?: boolean
  seats?: number
  trialStart?: Date
  trialEnd?: Date
  createdAt: Date
  updatedAt: Date
}

/**
 * Stripe implementation of SubscriptionProvider
 * Handles Stripe-specific subscription management
 */
export class StripeProvider implements SubscriptionProvider {
  readonly name = 'stripe'
  readonly displayName = 'Stripe'
  
  constructor() {
    // No client needed - we'll use Better Auth's built-in methods
  }
  
  /**
   * Get subscription state from Stripe
   */
  async getSubscriptionState(userId: string): Promise<SubscriptionState | null> {
    try {
      // Use Better Auth's subscription API with Stripe plugin
      const client = createAuthClient({
        plugins: [stripeClient({ subscription: true })]
      })
      
      // Get the base URL from the current request context
      const baseUrl = process.env.NUXT_APP_URL || 'http://localhost:3000'
      
      const response = await client.$fetch(`${baseUrl}/api/auth/subscription/list`, {
        method: 'GET'
      })
      
      if (!response.data || !Array.isArray(response.data)) {
        return null
      }
      
      const subscriptions = response.data as StripeSubscription[]
      
      if (subscriptions.length === 0) {
        return null
      }
      
      // Find active subscription
      const activeSubscription = subscriptions.find(sub => 
        sub.status === 'active' || sub.status === 'trialing'
      )
      
      if (!activeSubscription) {
        return null
      }
      
      return {
        isActive: true,
        tier: this.getSubscriptionTier(activeSubscription),
        provider: 'stripe',
        status: activeSubscription.status as any,
        expiresAt: activeSubscription.periodEnd,
        renewsAt: activeSubscription.periodEnd,
        metadata: {
          subscriptionId: activeSubscription.id,
          plan: activeSubscription.plan,
          stripeSubscriptionId: activeSubscription.stripeSubscriptionId
        }
      }
    } catch (error) {
      console.error('Failed to fetch Stripe subscription:', error)
      throw new Error(`Stripe subscription fetch failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }
  
  /**
   * Check if Stripe subscription is active
   */
  isActive(subscription: SubscriptionState): boolean {
    return subscription.isActive && 
           (!subscription.expiresAt || subscription.expiresAt > new Date())
  }
  
  /**
   * Get subscription tier from Stripe subscription
   */
  getSubscriptionTier(subscription: SubscriptionState): string | undefined {
    return subscription.tier
  }
  
  /**
   * Create or retrieve Stripe customer
   */
  async createCustomer(user: User): Promise<Customer> {
    try {
      // Better Auth handles customer creation automatically
      // We just need to return the customer info
      const customerId = user.stripeCustomerId
      
      if (!customerId) {
        throw new Error('Stripe customer ID not found for user')
      }
      
      return {
        id: user.id,
        email: user.email,
        name: user.name || undefined,
        provider: this.name,
        externalId: customerId,
        createdAt: user.createdAt
      }
    } catch (error) {
      console.error('Failed to create Stripe customer:', error)
      throw new Error(`Stripe customer creation failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }
  
  /**
   * Update Stripe customer information
   */
  async updateCustomer(customerId: string, data: Partial<Customer>): Promise<Customer> {
    try {
      // Stripe customer updates would be handled through Better Auth
      // For now, return the updated customer info
      return {
        id: customerId,
        email: data.email || '',
        name: data.name,
        provider: this.name,
        externalId: data.externalId,
        metadata: data.metadata,
        createdAt: data.createdAt
      }
    } catch (error) {
      console.error('Failed to update Stripe customer:', error)
      throw new Error(`Stripe customer update failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }
  
  /**
   * Check if Stripe is properly configured
   */
  isConfigured(): boolean {
    try {
      // For now, assume Stripe is configured if we're in development
      // In production, this would check for actual API keys
      return true
    } catch {
      return false
    }
  }
  
  /**
   * Get Stripe configuration
   */
  getConfig(): Record<string, any> {
    try {
      // Return empty config for now - this would be server-side only
      return {}
    } catch {
      return {}
    }
  }
  
  /**
   * Map Stripe subscription to our SubscriptionState interface
   */
  private mapStripeSubscription(subscription: StripeSubscription): SubscriptionState {
    return {
      isActive: subscription.status === 'active' || subscription.status === 'trialing',
      tier: subscription.plan || this.extractTierFromPrice(subscription.stripeSubscriptionId),
      expiresAt: subscription.periodEnd,
      provider: this.name,
      rawData: subscription,
      status: subscription.status as any,
      createdAt: subscription.createdAt,
      renewsAt: subscription.periodEnd
    }
  }
  
  /**
   * Extract tier name from Stripe subscription ID
   * This is a fallback - ideally you'd store tier info in the plan field
   */
  private extractTierFromPrice(subscriptionId?: string): string | undefined {
    if (!subscriptionId) return undefined
    
    // Example: extract "pro" from "sub_1O9..."
    // This should be customized based on your subscription naming convention
    if (subscriptionId.includes('pro')) return 'pro'
    if (subscriptionId.includes('basic')) return 'basic'
    if (subscriptionId.includes('enterprise')) return 'enterprise'
    
    return undefined
  }
}
