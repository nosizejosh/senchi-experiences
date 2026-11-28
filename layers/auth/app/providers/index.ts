import type { ProviderRegistry, SubscriptionProvider, SubscriptionValidationOptions, SubscriptionValidationResult } from '#layers/shared/app/types/subscription'
import type { User } from '#layers/shared/app/types/user'
import { StripeProvider } from './StripeProvider'
import { PolarProvider } from './PolarProvider'

/**
 * Provider Registry - Manages multiple payment providers
 * Provides fallback support and unified interface
 */
export class ProviderManager {
  private providers: Map<string, SubscriptionProvider> = new Map()
  private defaultProvider: string = 'stripe'
  private fallbackProviders: string[] = []
  
  constructor() {
    this.registerProviders()
  }
  
  /**
   * Register all available providers
   */
  private registerProviders(): void {
    // Register Stripe provider
    const stripeProvider = new StripeProvider()
    if (stripeProvider.isConfigured()) {
      this.providers.set('stripe', stripeProvider)
    }
    
    // Register Polar provider
    const polarProvider = new PolarProvider()
    if (polarProvider.isConfigured()) {
      this.providers.set('polar', polarProvider)
    }
    
    // Set default and fallback providers based on configuration
    this.setDefaultProviders()
  }
  
  /**
   * Set default and fallback providers from runtime config
   */
  private setDefaultProviders(): void {
    try {
      const runtimeConfig = useRuntimeConfig()
      const configuredProviders = Array.from(this.providers.keys())
      
      if (configuredProviders.length === 0) {
        console.warn('No payment providers are configured')
        return
      }
      
      // Set default provider
      const defaultFromConfig = (runtimeConfig.public.defaultPaymentProvider as string) || 
                               configuredProviders[0]
      
      if (this.providers.has(defaultFromConfig)) {
        this.defaultProvider = defaultFromConfig
      } else {
        console.warn(`Default provider '${defaultFromConfig}' not configured, using '${configuredProviders[0]}'`)
        this.defaultProvider = configuredProviders[0]
      }
      
      // Set fallback providers
      const fallbackFromConfig = (runtimeConfig.public.fallbackPaymentProviders as string[]) || 
                               configuredProviders.filter((p: string) => p !== this.defaultProvider)
      
      this.fallbackProviders = fallbackFromConfig.filter((p: string) => this.providers.has(p))
      
      console.log(`Payment providers configured: Default=${this.defaultProvider}, Fallbacks=[${this.fallbackProviders.join(', ')}]`)
    } catch (error) {
      console.error('Failed to set default providers:', error)
      // Fallback to first available provider
      const availableProviders = Array.from(this.providers.keys())
      if (availableProviders.length > 0) {
        this.defaultProvider = availableProviders[0]
        this.fallbackProviders = availableProviders.filter((p: string) => p !== this.defaultProvider)
      }
    }
  }
  
  /**
   * Get provider by name
   */
  getProvider(name: string): SubscriptionProvider | null {
    return this.providers.get(name) || null
  }
  
  /**
   * Get default provider
   */
  getDefaultProvider(): SubscriptionProvider | null {
    return this.getProvider(this.defaultProvider)
  }
  
  /**
   * Get fallback providers
   */
  getFallbackProviders(): SubscriptionProvider[] {
    return this.fallbackProviders
      .map(name => this.getProvider(name))
      .filter((p): p is SubscriptionProvider => p !== null)
  }
  
  /**
   * Get all configured providers
   */
  getAllProviders(): SubscriptionProvider[] {
    return Array.from(this.providers.values())
  }
  
  /**
   * Validate subscription across providers with fallback support
   */
  async validateSubscription(
    user: User, 
    options: SubscriptionValidationOptions = {}
  ): Promise<SubscriptionValidationResult> {
    const {
      enableFallback = true,
      throwOnFailure = false
    } = options
    
    const errors: string[] = []
    let usedFallback = false
    
    // Try default provider first
    try {
      const defaultProvider = this.getDefaultProvider()
      if (!defaultProvider) {
        throw new Error('No default payment provider configured')
      }
      
      const subscription = await defaultProvider.getSubscriptionState(user.id)
      
      if (!subscription) {
        throw new Error('No subscription found')
      }
      
      if (!defaultProvider.isActive(subscription)) {
        throw new Error('Subscription not active')
      }
      
      return {
        isValid: true,
        provider: defaultProvider.name,
        subscription,
        usedFallback: false
      }
    } catch (error) {
      errors.push(`${this.defaultProvider}: ${error instanceof Error ? error.message : 'Unknown error'}`)
      
      // Try fallback providers if enabled
      if (enableFallback && this.fallbackProviders.length > 0) {
        for (const fallbackProvider of this.getFallbackProviders()) {
          try {
            const subscription = await fallbackProvider.getSubscriptionState(user.id)
            
            if (!subscription) {
              throw new Error('No subscription found')
            }
            
            if (!fallbackProvider.isActive(subscription)) {
              throw new Error('Subscription not active')
            }
            
            console.log(`Subscription validated using fallback provider: ${fallbackProvider.name}`)
            usedFallback = true
            
            return {
              isValid: true,
              provider: fallbackProvider.name,
              subscription,
              usedFallback: true
            }
          } catch (fallbackError) {
            errors.push(`${fallbackProvider.name}: ${fallbackError instanceof Error ? fallbackError.message : 'Unknown error'}`)
            continue
          }
        }
      }
      
      // All providers failed
      const result: SubscriptionValidationResult = {
        isValid: false,
        provider: this.defaultProvider,
        subscription: null,
        error: errors.join('; '),
        usedFallback
      }
      
      if (throwOnFailure) {
        throw new Error(`Subscription validation failed: ${result.error}`)
      }
      
      return result
    }
  }
  
  /**
   * Get provider registry information
   */
  getRegistry(): ProviderRegistry {
    return {
      providers: Object.fromEntries(
        Array.from(this.providers.entries()).map(([name, provider]) => [
          name,
          provider
        ])
      ),
      defaultProvider: this.defaultProvider,
      fallbackProviders: this.fallbackProviders,
      enableFallback: this.fallbackProviders.length > 0
    }
  }
  
  /**
   * Check if any providers are configured
   */
  hasConfiguredProviders(): boolean {
    return this.providers.size > 0
  }
  
  /**
   * Get provider configuration status
   */
  getConfigurationStatus(): Record<string, { configured: boolean; displayName: string }> {
    const status: Record<string, { configured: boolean; displayName: string }> = {}
    
    // Always include known providers even if not configured
    const knownProviders = ['stripe', 'polar']
    
    for (const name of knownProviders) {
      const provider = this.providers.get(name)
      status[name] = {
        configured: !!provider?.isConfigured(),
        displayName: provider?.displayName || name.charAt(0).toUpperCase() + name.slice(1)
      }
    }
    
    return status
  }
}

// Singleton instance for global use
let providerManagerInstance: ProviderManager | null = null

/**
 * Get the global provider manager instance
 */
export function getProviderManager(): ProviderManager {
  if (!providerManagerInstance) {
    providerManagerInstance = new ProviderManager()
  }
  return providerManagerInstance
}

/**
 * Reset the provider manager instance (useful for testing)
 */
export function resetProviderManager(): void {
  providerManagerInstance = null
}

// Export individual providers for direct use if needed
export { StripeProvider, PolarProvider }
