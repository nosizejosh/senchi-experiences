# System Admin Architecture

## Overview

This document describes the system administrator architecture, which separates platform-level administrators from organization-level administrators.

## System Admin vs Organization Admin

### System Admin (`role='sys-admin'`)
- **Level**: Platform/Application level
- **Scope**: Global access across entire application
- **Capabilities**:
  - Access System Maintenance pages
  - Manage all users across all organizations
  - View audit logs for entire platform
  - Perform database maintenance operations
  - Grant/revoke sys-admin role to other users
- **Requirements**:
  - Do NOT require an organization
  - Do NOT require a subscription/billing
  - Do NOT get Stripe/Polar customers created automatically
- **Use Case**: Platform operators, DevOps, support staff

### Organization Admin (`role='admin'` in organization context)
- **Level**: Organization/Tenant level
- **Scope**: Limited to their organization
- **Capabilities**:
  - Invite members to their organization
  - Manage organization billing
  - Update organization settings
  - View organization audit logs
- **Requirements**:
  - Must belong to an organization
  - Organization must have valid subscription (unless in trial)
- **Use Case**: Company administrators, team leads

## Implementation Details

### 1. User Role Field

System admin status is stored in the `user.role` column (Better Auth admin plugin):

```sql
-- System admin
UPDATE "user" SET role = 'sys-admin' WHERE email = 'admin@example.com';

-- Regular user (default)
UPDATE "user" SET role = 'user' WHERE email = 'user@example.com';
```

### 2. Bootstrap Plugin

**File**: `server/plugins/bootstrap.ts`

The bootstrap plugin runs on every server startup and:

1. **Part 1 - Pristine DB**: If database is empty, creates first superadmin
   - Uses `NUXT_SUPER_ADMIN_EMAILS` (first email)
   - Uses `NUXT_SUPER_ADMIN_INITIAL_PASSWORD`
   - Sets `emailVerified: true` and `role: 'sys-admin'`

2. **Part 2 - Idempotent Role Sync**: Always runs on startup
   - Finds all users matching `NUXT_SUPER_ADMIN_EMAILS`
   - Ensures their `role` is set to `'sys-admin'`
   - Safe to run repeatedly (idempotent)

**Environment Variables**:
```bash
# Comma-separated list of sys-admin emails
NUXT_SUPER_ADMIN_EMAILS=admin@example.com,ops@example.com

# Initial password (only for pristine DB, remove after first login)
NUXT_SUPER_ADMIN_INITIAL_PASSWORD=SecurePassword123!
```

### 3. Authentication Flow

**Middleware**: `layers/auth/app/middleware/subscription.global.ts`

```typescript
// System admins bypass subscription checks
if ((auth.user.value as any)?.role === 'sys-admin') {
  return // Skip billing/subscription validation
}

// Regular users must have valid subscription
const { data: planStatus } = await useFetch('/api/billing/status')
if (!planStatus.value?.data?.isValid) {
  return navigateTo('/upgrade')
}
```

**Key Points**:
- Sys-admins skip subscription middleware entirely
- They can login without creating/joining an organization
- They can access the app immediately after signup

### 4. Access Control

**System Maintenance Pages**: `layers/system-maintenance/app/pages/[tenant_slug]/system.vue`

```typescript
// Guard: only sys-admins can access
onMounted(() => {
  if ((user.value as any)?.role !== 'sys-admin') {
    navigateTo(`/${tenantSlug}`)
  }
})
```

**Navigation Visibility**: `layers/shell/app/layouts/admin.vue`

```typescript
// System Maintenance link only visible to sys-admins
const canViewSystem = computed(() => 
  (user.value as any)?.role === 'sys-admin'
)
```

### 5. Payment Provider Integration

**Stripe & Polar Configuration**: `server/utils/stripe.ts`, `server/utils/polar.ts`

```typescript
// Better Auth recommended pattern for on-demand customer creation
export const setupStripe = () => stripe({
  stripeClient: createStripeClient(),
  createCustomerOnSignUp: false, // Don't create automatically
  // ...
})

export const setupPolar = () => polar({
  client,
  createCustomerOnSignUp: false, // Don't create automatically
  // ...
})
```

**Customer Creation Flow**:

1. **On Signup**: No customer created (for ANY user)
2. **On Subscription Attempt**: Better Auth checkout plugin automatically creates customer
3. **For Sys-Admins**: Never subscribe → never get customer record

This is the **Better Auth recommended pattern** for scenarios where:
- Not all users need payment customers
- Customer creation should be deferred until subscription intent
- Avoiding unnecessary payment provider API calls

**Fallback Functions** (for migrations/edge cases):
- `ensureStripeCustomer(user)` - Creates Stripe customer if needed
- `ensurePolarCustomer(user)` - Creates Polar customer if needed

These are called by `/api/admin/maintenance/ensure-payment-customers` for bulk migrations.

## Testing System Admin Flow

### 1. Reset Database
```bash
npx supabase db reset
```

### 2. Configure Environment
```bash
# .env
NUXT_SUPER_ADMIN_EMAILS=admin@example.com
NUXT_SUPER_ADMIN_INITIAL_PASSWORD=YourSecurePassword123!
```

### 3. Start Server
```bash
npm run dev
```

### 4. Verify Bootstrap
Check server logs for:
```
[bootstrap] Created superadmin: admin@example.com
[bootstrap] ⚠ Change the initial password after first login and remove NUXT_SUPER_ADMIN_INITIAL_PASSWORD from env
```

### 5. Login as Sys-Admin
- Navigate to `/signin`
- Login with `admin@example.com` and password
- Should land on home page (no redirect loop)
- Should see "System Maintenance" in navigation

### 6. Verify No Customer Created
```sql
-- Check user has sys-admin role
SELECT id, email, role, stripe_customer_id, polar_customer_id 
FROM "user" 
WHERE email = 'admin@example.com';

-- Should show:
-- role: 'sys-admin'
-- stripe_customer_id: NULL
-- polar_customer_id: NULL
```

### 7. Access System Maintenance
- Click "System Maintenance" in nav
- Should access without errors
- Can view:
  - Audit Log
  - Database Stats
  - Users (with RBAC management)
  - Subscriptions
  - Access Control

## Common Scenarios

### Scenario 1: Sys-Admin Creates Organization

A sys-admin can optionally create or join organizations:

1. Sys-admin creates organization → becomes owner
2. Organization requires subscription (unless in trial)
3. When org owner subscribes → Stripe/Polar customer created
4. Sys-admin now has dual roles:
   - Platform sys-admin (global)
   - Organization owner (scoped to that org)

### Scenario 2: Promoting User to Sys-Admin

**Via Access Control Page** (UI):
1. Login as existing sys-admin
2. Navigate to System Maintenance → Access Control
3. Find user in table
4. Click role badge dropdown → Select "System Administrator"

**Via Database** (Direct):
```sql
UPDATE "user" SET role = 'sys-admin' WHERE email = 'promote@example.com';
```

**Via Environment** (Bootstrap):
```bash
# Add to .env
NUXT_SUPER_ADMIN_EMAILS=existing@example.com,new@example.com
```
Restart server → bootstrap plugin elevates the new email

### Scenario 3: Regular User Signup

1. User signs up → `role: 'user'` (default)
2. No Stripe/Polar customer created
3. User creates/joins organization
4. Organization in trial → user can access app
5. Trial expires → user must subscribe
6. On subscription → Stripe/Polar customer created on-demand
7. User gets active subscription → full access

## Security Considerations

1. **Sys-Admin Role is Powerful**
   - Grant sparingly
   - Use `NUXT_SUPER_ADMIN_EMAILS` for permanent sys-admins
   - Remove `NUXT_SUPER_ADMIN_INITIAL_PASSWORD` after first login

2. **Self-Demotion Protection**
   - Access Control page prevents sys-admins from demoting themselves
   - Ensures at least one sys-admin always exists

3. **Audit Logging**
   - All sys-admin actions logged to `audit_log` table
   - Category: `system` for platform-level operations
   - Category: `user` for user management

4. **Organization Isolation**
   - Sys-admins can see all orgs but must explicitly join to manage
   - Organization data protected by RLS policies
   - Sys-admins bypass subscription checks, not RLS

## Troubleshooting

### Issue: Sys-Admin Can't Login (Redirect Loop)

**Cause**: Subscription middleware blocking sys-admin

**Fix**: Verify middleware bypass in `subscription.global.ts`:
```typescript
if ((auth.user.value as any)?.role === 'sys-admin') {
  return // This line must be present
}
```

### Issue: System Maintenance Not Visible

**Cause**: User doesn't have `role='sys-admin'`

**Fix**: Check database:
```sql
SELECT email, role FROM "user" WHERE email = 'your@email.com';
```

If role is wrong, update:
```sql
UPDATE "user" SET role = 'sys-admin' WHERE email = 'your@email.com';
```

### Issue: Polar/Stripe Customer Created on Signup

**Cause**: `createCustomerOnSignUp: true` in plugin config

**Fix**: Verify in `server/utils/stripe.ts` and `server/utils/polar.ts`:
```typescript
createCustomerOnSignUp: false, // Must be false
```

## References

- Better Auth Admin Plugin: https://better-auth.com/docs/plugins/admin
- Better Auth Stripe Plugin: https://better-auth.com/docs/plugins/stripe
- Better Auth Polar Plugin: https://better-auth.com/docs/plugins/polar
- Better Auth Hooks: https://better-auth.com/docs/concepts/hooks
