import type { CustomerState } from '@polar-sh/sdk/models/components/customerstate.js'
import type { Customer, SubscriptionProvider, SubscriptionState } from '#layers/shared/app/types/subscription'
import type { User } from '#layers/shared/app/types/user'
import { polarClient } from '@polar-sh/better-auth'
import { createAuthClient } from 'better-auth/vue'

/**
 * Polar implementation of SubscriptionProvider
 * Handles Polar-specific subscription management
 */
export class PolarProvider implements SubscriptionProvider {
  readonly name = 'polar'
  readonly displayName = 'Polar'
  
  private client: ReturnType<typeof createAuthClient>
  
  constructor() {
    this.client = createAuthClient({
      plugins: [polarClient()]
    })
  }
  
  /**
   * Get subscription state from Polar
   */
  async getSubscriptionState(userId: string): Promise<SubscriptionState | null> {
    try {
      // Use Better Auth's customer API which wraps Polar's customer.state()
      const response = await this.client.$fetch('/api/auth/customer/state', {
        method: 'GET'
      })
      
      if (!response.data) {
        return null
      }
      
      const customerState = response.data as CustomerState
      return this.mapPolarCustomerState(customerState)
    } catch (error) {
      console.error('Failed to fetch Polar customer state:', error)
      throw new Error(`Polar customer state fetch failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }
  
  /**
   * Check if Polar subscription is active
   */
  isActive(subscription: SubscriptionState): boolean {
    return subscription.isActive && 
           (!subscription.expiresAt || subscription.expiresAt > new Date())
  }
  
  /**
   * Get subscription tier from Polar subscription
   */
  getSubscriptionTier(subscription: SubscriptionState): string | undefined {
    return subscription.tier
  }
  
  /**
   * Create or retrieve Polar customer
   */
  async createCustomer(user: User): Promise<Customer> {
    try {
      // Better Auth handles customer creation automatically
      // We just need to return the customer info
      const customerId = user.polarCustomerId
      
      if (!customerId) {
        throw new Error('Polar customer ID not found for user')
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
      console.error('Failed to create Polar customer:', error)
      throw new Error(`Polar customer creation failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }
  
  /**
   * Update Polar customer information
   */
  async updateCustomer(customerId: string, data: Partial<Customer>): Promise<Customer> {
    try {
      // Polar customer updates would be handled through Better Auth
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
      console.error('Failed to update Polar customer:', error)
      throw new Error(`Polar customer update failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }
  
  /**
   * Check if Polar is properly configured
   */
  isConfigured(): boolean {
    try {
      const runtimeConfig = useRuntimeConfig()
      return !!(
        runtimeConfig.polarAccessToken &&
        runtimeConfig.polarWebhookSecret &&
        runtimeConfig.polarProductIdProMonth
      )
    } catch {
      return false
    }
  }
  
  /**
   * Get Polar configuration
   */
  getConfig(): Record<string, any> {
    try {
      const runtimeConfig = useRuntimeConfig()
      return {
        accessToken: runtimeConfig.polarAccessToken,
        server: runtimeConfig.polarServer,
        webhookSecret: runtimeConfig.polarWebhookSecret,
        productIdProMonth: runtimeConfig.polarProductIdProMonth,
        productIdProYear: runtimeConfig.polarProductIdProYear
      }
    } catch {
      return {}
    }
  }
  
  /**
   * Map Polar customer state to our SubscriptionState interface
   */
  private mapPolarCustomerState(customerState: CustomerState): SubscriptionState {
    // Check if customer has any active subscriptions
    const activeSubscriptions = customerState.activeSubscriptions || []
    const hasActiveSubscription = activeSubscriptions.length > 0
    
    // Get the most recent active subscription
    const latestSubscription = hasActiveSubscription 
      ? activeSubscriptions[0] // Polar returns them in order
      : null
    
    return {
      isActive: hasActiveSubscription,
      tier: this.extractTierFromSubscription(latestSubscription),
      expiresAt: latestSubscription?.endedAt || undefined,
      provider: this.name,
      rawData: customerState,
      status: hasActiveSubscription ? 'active' : undefined,
      createdAt: customerState.createdAt ? new Date(customerState.createdAt) : undefined,
      renewsAt: latestSubscription?.renewsAt || undefined
    }
  }
  
  /**
   * Extract tier name from Polar subscription
   */
  private extractTierFromSubscription(subscription?: any): string | undefined {
    if (!subscription) return undefined
    
    // Try to get tier from subscription product name
    if (subscription.product?.name) {
      const productName = subscription.product.name.toLowerCase()
      if (productName.includes('pro')) return 'pro'
      if (productName.includes('basic')) return 'basic'
      if (productName.includes('enterprise')) return 'enterprise'
      return productName
    }
    
    // Try to get from subscription metadata
    if (subscription.metadata?.tier) {
      return subscription.metadata.tier
    }
    
    // Fallback to product ID parsing
    if (subscription.productId) {
      return this.extractTierFromProductId(subscription.productId)
    }
    
    return undefined
  }
  
  /**
   * Extract tier name from Polar product ID
   */
  private extractTierFromProductId(productId?: string): string | undefined {
    if (!productId) return undefined
    
    // Example: extract "pro" from product ID
    // This should be customized based on your product ID naming convention
    if (productId.includes('pro')) return 'pro'
    if (productId.includes('basic')) return 'basic'
    if (productId.includes('enterprise')) return 'enterprise'
    
    return undefined
  }
}
