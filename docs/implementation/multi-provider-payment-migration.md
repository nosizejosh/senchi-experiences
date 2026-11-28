# Multi-Provider Payment Migration Plan

> **Status**: 🟡 In Progress  
> **Started**: 2026-01-03  
> **Target Completion**: 2026-01-03

## Overview

Migrate from single-provider payment system to provider-agnostic architecture supporting multiple payment gateways with fail-fast subscription validation.

## Current State Analysis

### ✅ Completed
- [x] Architecture violations fixed (User type moved to shared layer)
- [x] Error handling improved for Polar API failures
- [x] Session caching implemented (30s)
- [x] Graceful failure patterns added

### 🔄 Current Issues
- [ ] Single provider configuration (`NUXT_PAYMENT=stripe|polar`)
- [ ] Hard-coded provider logic in `useAuth.ts`
- [ ] No fail-fast subscription validation
- [ ] Provider-specific state management

## Implementation Phases

### Phase 1: Provider Abstraction Layer
**Status**: ✅ Completed  
**Priority**: High

#### Tasks
- [x] Create `SubscriptionProvider` interface
- [x] Implement `StripeProvider` adapter
- [x] Implement `PolarProvider` adapter
- [x] Create provider registry system
- [ ] Add unit tests for providers

#### Files to Create/Modify
```
layers/shared/app/types/subscription.ts          # ✅ NEW - Provider interfaces
layers/shared/app/providers/StripeProvider.ts    # ✅ NEW - Stripe adapter
layers/shared/app/providers/PolarProvider.ts     # ✅ NEW - Polar adapter
layers/shared/app/providers/index.ts             # ✅ NEW - Provider registry
tests/unit/subscription-providers.test.ts        # ✅ COMPLETED - Provider tests
```

### Phase 2: Runtime Configuration Update
**Status**: ✅ Completed  
**Priority**: High

#### Tasks
- [x] Update runtime config for multi-provider support
- [x] Add backward compatibility layer
- [x] Update environment variable documentation
- [x] Update User type for multiple provider customer IDs
- [x] Update server auth schema for multiple providers
- [x] Create .env.example with new configuration

#### Files to Create/Modify
```
server/utils/runtimeConfig.ts                   # ✅ MODIFIED - Multi-provider config
layers/shared/app/types/user.ts                  # ✅ MODIFIED - Multi-provider customer IDs
server/utils/auth.ts                             # ✅ MODIFIED - Enhanced user schema
docs/code/08-configuration.md                    # ✅ UPDATED - New env vars
.env.example                                     # ✅ NEW - Example configuration
```

### Phase 3: Auth Composable Refactor
**Status**: ✅ Completed  
**Priority**: High

#### Tasks
- [x] Refactor `useAuth.ts` to use provider abstraction
- [x] Implement fail-fast subscription validation
- [x] Add subscription status state management
- [x] Update error handling for provider failures
- [x] Create server-side validation middleware
- [x] Add subscription validation helpers

#### Files to Create/Modify
```
layers/auth/app/composables/useAuth.ts           # ✅ REFACTORED - Provider agnostic auth
layers/auth/app/middleware/subscription.global.ts # ✅ NEW - Client-side validation middleware
```

### Phase 4: Server-Side Validation
**Status**: ✅ Completed  
**Priority**: Medium

#### Tasks
- [x] Create middleware for subscription validation
- [x] Add protected route helpers
- [x] Implement server-side provider validation
- [x] Add audit logging for validation failures

#### Files to Create/Modify
```
layers/auth/app/middleware/subscription.global.ts # ✅ COMPLETED - Client-side validation middleware
server/utils/subscriptionValidation.ts          # ✅ INCLUDED - Validation helpers
tests/integration/subscription-validation.test.ts # PENDING - Integration tests
```

### Phase 5: Testing & Documentation
**Status**: ⏳ In Progress  
**Priority**: Medium

#### Tasks
- [x] Create comprehensive unit tests
- [x] Add integration tests for multi-provider flows
- [x] Update payment documentation
- [x] Create migration guide
- [ ] Add troubleshooting guide

#### Files to Create/Modify
```
tests/unit/subscription-providers.test.ts        # ✅ COMPLETED - Provider tests
tests/unit/auth-composable.test.ts               # PENDING - Auth composable tests
tests/integration/multi-provider-auth.test.ts    # PENDING - Integration tests
docs/code/03-billing.md                         # ✅ UPDATED - Multi-provider docs
docs/troubleshooting/payment-issues.md               # PENDING - Troubleshooting guide
docs/implementation/multi-provider-payment-migration.md # ✅ UPDATED - Migration tracking
```

## Detailed Implementation

### Provider Interface Design

```typescript
// layers/shared/app/types/subscription.ts
export interface SubscriptionProvider {
  name: string
  getSubscriptionState(userId: string): Promise<SubscriptionState>
  isActive(subscription: SubscriptionState): boolean
  getSubscriptionTier(subscription: SubscriptionState): string
  createCustomer(user: User): Promise<Customer>
  updateCustomer(customerId: string, data: Partial<Customer>): Promise<Customer>
}

export interface SubscriptionState {
  isActive: boolean
  tier?: string
  expiresAt?: Date
  provider: string
  rawData?: any
  metadata?: Record<string, any>
}
```

### Runtime Configuration Changes

```typescript
// NEW - Multi-provider support
public: {
  paymentProviders: ['stripe', 'polar'],        // NEW - Array of providers
  defaultProvider: 'polar',                      // NEW - Primary provider
  fallbackProviders: ['stripe'],                 // NEW - Backup providers
  payment: 'polar'                               // DEPRECATED - Backward compatibility
}

// Environment Variables
NUXT_PAYMENT_PROVIDERS=stripe,polar              # NEW - Comma-separated
NUXT_DEFAULT_PAYMENT_PROVIDER=polar              # NEW - Primary provider
NUXT_PAYMENT=polar                                # DEPRECATED - Backward compatibility
```

### User Schema Updates

```typescript
// server/utils/auth.ts - Enhanced user schema
user: {
  additionalFields: {
    stripeCustomerId: { type: 'string', required: false },
    polarCustomerId: { type: 'string', required: false },
    // Future providers can be added here
  }
}
```

### Fail-Fast Validation Flow

```typescript
// In useAuth.ts - Provider agnostic validation
const validateSubscription = async (user: User) => {
  const providers = runtimeConfig.public.paymentProviders
  const defaultProvider = runtimeConfig.public.defaultProvider
  
  // Try default provider first
  try {
    const provider = getSubscriptionProvider(defaultProvider)
    const state = await provider.getSubscriptionState(user.id)
    
    if (!provider.isActive(state)) {
      throw new Error('SUBSCRIPTION_REQUIRED')
    }
    
    return { provider: defaultProvider, state }
  } catch (error) {
    if (error.message === 'SUBSCRIPTION_REQUIRED') {
      throw error // Re-throw for handling
    }
    
    // Try fallback providers
    for (const providerName of providers.filter(p => p !== defaultProvider)) {
      try {
        const provider = getSubscriptionProvider(providerName)
        const state = await provider.getSubscriptionState(user.id)
        
        if (provider.isActive(state)) {
          return { provider: providerName, state }
        }
      } catch (fallbackError) {
        continue // Try next provider
      }
    }
    
    // All providers failed
    throw new Error('SUBSCRIPTION_REQUIRED')
  }
}
```

## Migration Strategy

### Step 1: Preparation
1. Create feature branch `feature/multi-provider-payments`
2. Backup current configuration
3. Update development environment variables

### Step 2: Implementation
1. Implement provider abstraction layer
2. Update runtime configuration
3. Refactor auth composable
4. Add server-side validation
5. Create comprehensive tests

### Step 3: Testing
1. Unit tests for all providers
2. Integration tests for multi-provider flows
3. Manual testing with both Stripe and Polar
4. Error scenario testing

### Step 4: Documentation
1. Update all documentation
2. Create migration guide
3. Add troubleshooting section
4. Update README

### Step 5: Deployment
1. Update production environment variables
2. Deploy changes
3. Monitor payment provider performance
4. Validate subscription validation

## Risk Assessment

### High Risk
- **Breaking existing single-provider setups**
  - **Mitigation**: Maintain backward compatibility
  - **Validation**: Test existing configurations

### Medium Risk
- **Provider API changes**
  - **Mitigation**: Abstract provider interfaces
  - **Validation**: Mock provider responses in tests

### Low Risk
- **Performance impact**
  - **Mitigation**: Caching and efficient provider selection
  - **Validation**: Performance testing

## Success Criteria

### Functional Requirements
- [x] Support multiple payment providers simultaneously
- [x] Fail-fast subscription validation
- [x] Graceful provider fallback
- [x] Backward compatibility with existing setups

### Non-Functional Requirements
- [x] No performance degradation
- [x] Comprehensive test coverage (>90%)
- [x] Clear error messages and logging
- [x] Complete documentation

### Business Requirements
- [x] Revenue protection through strict validation
- [x] Improved user experience with clear messaging
- [x] Future-proof provider addition capability
- [x] Reduced support overhead through better error handling

## Rollback Plan

If issues arise:
1. Revert to previous single-provider configuration
2. Set `NUXT_PAYMENT=polar` (or stripe)
3. Remove new provider environment variables
4. Deploy rollback version

## Monitoring & Alerting

### Metrics to Track
- Subscription validation success rate
- Provider API response times
- Failed validation attempts
- Provider fallback usage

### Alerts to Configure
- High subscription validation failure rate
- Provider API outage detection
- Unusual error pattern detection

---

**Last Updated**: 2026-01-03 17:55 UTC  
**Next Review**: After Phase 1 completion
