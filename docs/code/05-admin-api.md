# Admin API

This document covers the admin-only API endpoints for managing users, viewing data, and performing maintenance tasks.

## Table of Contents

- [Overview](#overview)
- [Authentication & Authorization](#authentication--authorization)
- [Dynamic Table Listing](#dynamic-table-listing)
- [Maintenance Endpoints](#maintenance-endpoints)
- [Frontend Components](#frontend-components)
- [Key Files](#key-files)

---

## Overview

The Admin API provides:

- **Dynamic table listing** with filtering, sorting, and pagination
- **Record counting** for dashboard statistics
- **Maintenance operations** for system management
- **Role-based access control** (admin users only)

All admin endpoints are prefixed with `/api/admin/`.

---

## Authentication & Authorization

### Middleware Protection

**File:** `server/middleware/1.auth.ts`

```typescript
import { requireAuth } from '~~/server/utils/auth'

export default defineEventHandler(async (event) => {
  const path = event.path

  if (path?.startsWith('/api/admin')) {
    // Require authenticated user
    const user = await requireAuth(event)
    
    // Require admin role
    if (user.role !== 'admin') {
      throw createError({
        statusCode: 403,
        statusMessage: 'Forbidden',
        message: 'Admin access required.'
      })
    }
  }
})
```

### Setting Admin Role

Admin users are identified by `role: 'admin'` in the user table. Set this manually in the database or via the Better Auth admin plugin.

---

## Dynamic Table Listing

### List Endpoint

**Endpoint:** `GET /api/admin/list/[tableName]`

**File:** `server/api/admin/list/[tableName].get.ts`

This endpoint provides dynamic access to any database table with filtering, sorting, and pagination.

#### Query Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `page` | number | Page number (default: 1) |
| `limit` | number | Items per page (default: 20, max: 100) |
| `filter` | JSON string | Array of filter conditions |
| `sort` | JSON string | Array of sort directives |
| `with` | JSON string | Related entities to include |

#### Filter Operations

```typescript
// Filter schema
const filterSchema = z.array(z.union([
  { col: string, op: 'eq', v: string },       // Equals
  { col: string, op: 'like', v: string },     // Contains (case-insensitive)
  { col: string, op: 'in', v: string[] },     // In list
  { col: string, op: 'between', v: [string, string] }  // Date range
]))
```

#### Examples

**Basic listing:**
```typescript
const { data, total, page, limit } = await $fetch('/api/admin/list/user')
```

**With filtering:**
```typescript
const { data } = await $fetch('/api/admin/list/user', {
  query: {
    filter: JSON.stringify([
      { col: 'role', op: 'eq', v: 'admin' },
      { col: 'emailVerified', op: 'eq', v: 'true' }
    ])
  }
})
```

**With sorting:**
```typescript
const { data } = await $fetch('/api/admin/list/user', {
  query: {
    sort: JSON.stringify([
      ['createdAt', 'desc'],
      ['name', 'asc']
    ])
  }
})
```

**With pagination:**
```typescript
const { data, total } = await $fetch('/api/admin/list/auditLog', {
  query: {
    page: 2,
    limit: 50
  }
})
```

#### Response Format

```typescript
{
  data: Array<TableRecord>,
  total: number,    // Total matching records
  page: number,     // Current page
  limit: number     // Items per page
}
```

### Count Endpoint

**Endpoint:** `GET /api/admin/count/[tableName]/[column]`

Returns the count of records, optionally grouped by a column.

---

## Maintenance Endpoints

### Database Stats

**Endpoint:** `GET /api/admin/maintenance/db-stats`

**File:** `server/api/admin/maintenance/db-stats.ts`

Returns database statistics for monitoring.

### Ensure Payment Customers

**Endpoint:** `POST /api/admin/maintenance/ensure-payment-customers`

**File:** `server/api/admin/maintenance/ensure-payment-customers.ts`

Ensures all users have corresponding Stripe/Polar customer records.

```typescript
export default defineEventHandler(async () => {
  const db = getDB()
  const users = await db.select().from(userTable)

  const results = {
    totalUsers: users.length,
    stripeResults: [],
    polarResults: []
  }

  for (const user of users) {
    // Ensure Stripe customer
    if (runtimeConfig.public.payment === 'stripe') {
      if (!user.stripeCustomerId) {
        try {
          const customer = await ensureStripeCustomer(user)
          await db.update(userTable).set({
            stripeCustomerId: customer.id
          }).where(eq(userTable.id, user.id))
          
          results.stripeResults.push({ userId: user.id, status: 'success' })
        } catch (error) {
          results.stripeResults.push({
            userId: user.id,
            status: 'error',
            message: error.message
          })
        }
      }
    }

    // Ensure Polar customer (similar logic)
  }

  return {
    success: true,
    data: results,
    summary: {
      totalUsers: results.totalUsers,
      stripeSuccessCount: results.stripeResults.filter(r => r.status === 'success').length,
      stripeErrorCount: results.stripeResults.filter(r => r.status === 'error').length
    }
  }
})
```

---

## Frontend Components

### AdminTable Component

**Location:** `layers/shared/app/components/AdminTable/`

A reusable data table component for admin pages with filtering, sorting, pagination, and column visibility.

```vue
<template>
  <AdminTable
    ref="table"
    table-name="user"
    :columns="columns"
    :filters="filters"
    :default-sort="[['createdAt', 'desc']]"
  />
</template>

<script setup lang="ts">
const columns = [
  { key: 'name', label: 'Name', sortable: true },
  { key: 'email', label: 'Email', sortable: true },
  { key: 'role', label: 'Role' },
  { key: 'createdAt', label: 'Created', sortable: true }
]

const filters = [
  { col: 'role', op: 'in', options: ['admin', 'user'] }
]
</script>
```

### useAdminTable Composable

**File:** `layers/shared/app/composables/useAdminTable.ts`

```typescript
export function useAdminTable(refName: string = 'table') {
  const adminTableRef = useTemplateRef<ComponentExposed<typeof AdminTable>>(refName)
  
  const refresh = () => {
    adminTableRef.value?.fetchTableData()
  }
  
  return { refresh }
}
```

---

## System Maintenance Layer Structure

The system-maintenance layer provides admin pages under `/:tenant_slug/system/*`:

```
layers/system-maintenance/
├── app/
│   ├── components/
│   │   └── users/
│   │       ├── CreateUserModal.vue
│   │       ├── BanUserModal.vue
│   │       └── i18n.json
│   └── pages/
│       └── [tenant_slug]/
│           ├── system.vue           # Tab navigation wrapper
│           └── system/
│               ├── index.vue        # Audit logs
│               ├── db-stats.vue     # Database statistics
│               ├── users.vue        # User management
│               ├── subscriptions.vue # Subscription management
│               ├── migration.vue    # Data migration
│               └── i18n.json
└── nuxt.config.ts
```

### Example Admin Page (Users)

```vue
<!-- layers/system-maintenance/app/pages/[tenant_slug]/system/users.vue -->
<template>
  <div class="h-full overflow-auto p-4">
    <AdminTable
      ref="table"
      table-name="user"
      :columns="userColumns"
      :filters="filters"
    >
      <template #header-actions>
        <UsersCreateUserModal @created="refresh" />
      </template>
      <template #actions="{ row }">
        <UsersBanUserModal :user="row" @banned="refresh" />
      </template>
    </AdminTable>
  </div>
</template>

<script setup lang="ts">
const { refresh } = useAdminTable()
// ... columns and filters setup
</script>
```

---

## Key Files

| File | Purpose |
|------|---------|
| `server/middleware/1.auth.ts` | Admin route protection |
| `server/api/admin/list/[tableName].get.ts` | Dynamic table listing |
| `server/api/admin/count/[tableName]/` | Record counting |
| `server/api/admin/maintenance/` | Maintenance endpoints |
| `server/utils/query.ts` | Filter processing utilities |
| `server/utils/db.ts` | Table validation (`isValidTable`) |
| `layers/shared/app/components/AdminTable/` | Admin table components |
| `layers/shared/app/composables/useAdminTable.ts` | Table refresh composable |
| `layers/system-maintenance/` | System maintenance layer |

---

## Related Documentation

- [Architecture Overview](./00-architecture-overview.md)
- [Authentication](./01-authentication.md) - Admin role
- [Database](./02-database.md) - Schema and queries
- [Audit Logging](./04-audit-logging.md) - Viewing logs
- [Middleware](./06-middleware.md) - Request processing
- [Layers](./layers.md) - Layer architecture
