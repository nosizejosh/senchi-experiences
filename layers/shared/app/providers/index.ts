export function getProviderManager() {
  return {
    hasConfiguredProviders: () => false,
    validateSubscription: async () => ({ isValid: false }),
    getConfigurationStatus: () => ({} as Record<string, { configured: boolean; displayName: string }>)
  }
}
