import type { User } from './user'

/**
 * Universal subscription state interface
 * Provides a consistent API across all payment providers
 */
export interface SubscriptionState {
  /** Whether the subscription is currently active */
  isActive: boolean
  
  /** Subscription tier/plan name */
  tier?: string
  
  /** When the subscription expires */
  expiresAt?: Date
  
  /** Payment provider identifier */
  provider: string
  
  /** Raw provider-specific data for advanced use cases */
  rawData?: any
  
  /** Additional metadata from provider */
  metadata?: Record<string, any>
  
  /** Subscription status for UI display */
  status?: 'active' | 'trialing' | 'canceled' | 'past_due' | 'unpaid'
  
  /** When the subscription was created */
  createdAt?: Date
  
  /** When the subscription will renew */
  renewsAt?: Date
}

/**
 * Customer information across providers
 */
export interface Customer {
  /** Unique customer identifier */
  id: string
  
  /** Customer email */
  email: string
  
  /** Customer name */
  name?: string
  
  /** Provider this customer belongs to */
  provider: string
  
  /** External customer ID in provider system */
  externalId?: string
  
  /** Customer metadata */
  metadata?: Record<string, any>
  
  /** When customer was created */
  createdAt?: Date
}

/**
 * Provider interface for payment gateways
 * All payment providers must implement this interface
 */
export interface SubscriptionProvider {
  /** Unique provider identifier */
  readonly name: string
  
  /** Human-readable provider name */
  readonly displayName: string
  
  /**
   * Get current subscription state for a user
   * @param userId - User ID from our system
   * @returns Subscription state or null if no subscription
   */
  getSubscriptionState(userId: string): Promise<SubscriptionState | null>
  
  /**
   * Check if subscription is active
   * @param subscription - Subscription state from provider
   * @returns Whether subscription is currently active
   */
  isActive(subscription: SubscriptionState): boolean
  
  /**
   * Get subscription tier/plan name
   * @param subscription - Subscription state from provider
   * @returns Tier name or undefined
   */
  getSubscriptionTier(subscription: SubscriptionState): string | undefined
  
  /**
   * Create or retrieve customer for user
   * @param user - User from our system
   * @returns Customer information
   */
  createCustomer(user: User): Promise<Customer>
  
  /**
   * Update customer information
   * @param customerId - Customer ID in our system
   * @param data - Customer data to update
   * @returns Updated customer information
   */
  updateCustomer(customerId: string, data: Partial<Customer>): Promise<Customer>
  
  /**
   * Check if provider is properly configured
   * @returns Whether provider is ready for use
   */
  isConfigured(): boolean
  
  /**
   * Get provider-specific configuration
   * @returns Provider configuration object
   */
  getConfig(): Record<string, any>
}

/**
 * Provider registry configuration
 */
export interface ProviderRegistry {
  /** Available providers */
  providers: Record<string, SubscriptionProvider>
  
  /** Default provider to use */
  defaultProvider: string
  
  /** Fallback providers in order of preference */
  fallbackProviders: string[]
  
  /** Whether to try fallback providers on failure */
  enableFallback: boolean
}

/**
 * Subscription validation result
 */
export interface SubscriptionValidationResult {
  /** Whether validation passed */
  isValid: boolean
  
  /** Provider that validated the subscription */
  provider: string
  
  /** Subscription state from provider */
  subscription: SubscriptionState | null
  
  /** Validation error if any */
  error?: string
  
  /** Whether fallback was used */
  usedFallback: boolean
}

/**
 * Subscription validation options
 */
export interface SubscriptionValidationOptions {
  /** Whether to try fallback providers */
  enableFallback?: boolean
  
  /** Whether to cache validation results */
  enableCache?: boolean
  
  /** Cache duration in milliseconds */
  cacheDuration?: number
  
  /** Whether to throw on validation failure */
  throwOnFailure?: boolean
}
