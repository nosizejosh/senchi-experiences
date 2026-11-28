import { getProviderManager } from '../../layers/auth/app/providers'

export default defineEventHandler(async (event) => {
  try {
    const providerManager = getProviderManager()
    
    // Test provider discovery
    const configurationStatus = providerManager.getConfigurationStatus()
    const hasConfiguredProviders = providerManager.hasConfiguredProviders()
    
    // Test runtime config
    const runtimeConfig = useRuntimeConfig()
    
    return {
      success: true,
      timestamp: new Date().toISOString(),
      providerManager: {
        hasConfiguredProviders,
        configurationStatus,
        availableProviders: Object.keys(configurationStatus)
      },
      runtimeConfig: {
        paymentProviders: runtimeConfig.public.paymentProviders,
        defaultPaymentProvider: runtimeConfig.public.defaultPaymentProvider,
        fallbackPaymentProviders: runtimeConfig.public.fallbackPaymentProviders,
        payment: runtimeConfig.public.payment
      },
      message: 'Multi-provider system is working!'
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      timestamp: new Date().toISOString()
    }
  }
})
