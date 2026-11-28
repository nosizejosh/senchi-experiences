/**
 * Feature Definitions - Defines all gated features in the application
 * 
 * Features are capabilities that can be enabled/disabled based on subscription plan.
 * This is Layer 1 of the permission system (Plan Features).
 * 
 * @see billing-tenant-permissions-architecture.md
 */

/**
 * All available features in the application
 * Each feature has a unique key and metadata for display
 */
export const FEATURES = {
  // Core features (all plans)
  basic_dashboard: {
    name: 'Dashboard',
    description: 'Access to main dashboard',
    category: 'core'
  },
  email_support: {
    name: 'Email Support',
    description: 'Support via email',
    category: 'support'
  },

  // Starter+ features
  api_access: {
    name: 'API Access',
    description: 'REST API access for integrations',
    category: 'integration'
  },
  priority_support: {
    name: 'Priority Support',
    description: '24-hour response time',
    category: 'support'
  },

  // Pro+ features
  custom_domain: {
    name: 'Custom Domain',
    description: 'Use your own domain',
    category: 'branding'
  },
  audit_log: {
    name: 'Audit Log',
    description: 'Track all user actions',
    category: 'security'
  },
  advanced_analytics: {
    name: 'Advanced Analytics',
    description: 'Detailed usage analytics and reports',
    category: 'analytics'
  },
  sso: {
    name: 'SSO',
    description: 'Single Sign-On integration',
    category: 'security'
  },
  white_label: {
    name: 'White Label',
    description: 'Remove branding',
    category: 'branding'
  },

  // Enterprise features
  dedicated_support: {
    name: 'Dedicated Support',
    description: 'Named account manager',
    category: 'support'
  },
  custom_integrations: {
    name: 'Custom Integrations',
    description: 'Custom API integrations',
    category: 'integration'
  },
  sla: {
    name: 'SLA',
    description: '99.9% uptime guarantee',
    category: 'enterprise'
  }
} as const

export type FeatureKey = keyof typeof FEATURES

/**
 * Features included in each plan
 * Maps plan names to their included features
 */
export const PLAN_FEATURES: Record<string, FeatureKey[]> = {
  free: [
    'basic_dashboard',
    'email_support'
  ],
  
  'pro-monthly': [
    'basic_dashboard',
    'email_support',
    'api_access',
    'priority_support',
    'custom_domain',
    'audit_log',
    'advanced_analytics'
  ],
  
  'pro-yearly': [
    'basic_dashboard',
    'email_support',
    'api_access',
    'priority_support',
    'custom_domain',
    'audit_log',
    'advanced_analytics'
  ],
  
  enterprise: [
    'basic_dashboard',
    'email_support',
    'api_access',
    'priority_support',
    'custom_domain',
    'audit_log',
    'advanced_analytics',
    'sso',
    'white_label',
    'dedicated_support',
    'custom_integrations',
    'sla'
  ]
}

/**
 * Check if a plan includes a specific feature
 */
export function planHasFeature(planName: string, feature: FeatureKey): boolean {
  const planFeatures = PLAN_FEATURES[planName]
  if (!planFeatures) return false
  return planFeatures.includes(feature)
}

/**
 * Get all features for a plan
 */
export function getPlanFeatures(planName: string): FeatureKey[] {
  return PLAN_FEATURES[planName] || PLAN_FEATURES.free
}

/**
 * Get feature metadata
 */
export function getFeature(featureKey: FeatureKey) {
  return FEATURES[featureKey]
}

/**
 * Get all features grouped by category
 */
export function getFeaturesByCategory() {
  const grouped: Record<string, Array<{ key: FeatureKey; feature: typeof FEATURES[FeatureKey] }>> = {}
  
  for (const [key, feature] of Object.entries(FEATURES)) {
    const category = feature.category
    if (!grouped[category]) {
      grouped[category] = []
    }
    grouped[category].push({ key: key as FeatureKey, feature })
  }
  
  return grouped
}
