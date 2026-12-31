# Organization Invitation System

This document covers the complete organization invitation system — from sending an invitation to a new member, through email delivery, to the acceptance flow and membership creation.

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Database Schema](#database-schema)
- [Sending Invitations](#sending-invitations)
- [Invitation Acceptance Flow](#invitation-acceptance-flow)
- [API Reference](#api-reference)
- [Middleware & Public Route Handling](#middleware--public-route-handling)
- [Email Integration](#email-integration)
- [Security Considerations](#security-considerations)
- [Key Files](#key-files)

---

## Overview

The invitation system allows organization owners and admins to invite new members by email. Invited users receive an email with a unique acceptance link. The system intelligently detects whether the invitee already has an account and routes them to the appropriate page (sign in or sign up) before accepting.

### Flow Summary

```
Owner/Admin sends invite
        ↓
Better Auth organization plugin creates invitation record (status: pending, 7-day expiry)
        ↓
sendInvitationEmail callback → Resend sends email with unique acceptance link
        ↓
Invitee clicks link → /accept-invitation/[id]
        ↓
Page loads invitation details (GET /api/org/invitations/[id])
Server checks: userExists = does this email have an account in our DB?
        ↓                                  ↓
[userExists = true]              [userExists = false]
  → /signin?email=...              → /signup/invited?email=...
  (email pre-filled)               (name + password only, email locked)
        ↓                                  ↓
          Authenticated → redirect back to /accept-invitation/[id]
                     ↓
     Click "Accept Invitation"
     → Better Auth: organization.acceptInvitation({ invitationId })
                     ↓
     User added as org member, redirect → /{org-slug}
```

---

## Architecture

### Components

| Component | File | Responsibility |
|-----------|------|----------------|
| Invite API | `server/api/org/invite.post.ts` | Validate role, create invitation, send email via Resend |
| Invitation Details API | `server/api/org/invitations/[id].get.ts` | Public endpoint: fetch invite details + `userExists` check |
| Acceptance Page | `app/pages/accept-invitation/[id].vue` | UI: smart auth redirect + accept/decline via Better Auth client |
| Invited Signup Page | `layers/auth/app/pages/signup/invited.vue` | Lightweight signup: name + password only, email locked, no company fields |
| Org Helpers | `server/utils/orgHelpers.ts` | `getActiveOrgId()`, `checkOrgRole()` |

### Better Auth Built-in Methods Used

The frontend uses Better Auth's `organizationClient()` plugin (exposed via `useAuth().organization`) for all accept/reject operations — no custom server routes needed:

| Operation | Better Auth Method |
|-----------|-------------------|
| Accept invitation | `organization.acceptInvitation({ invitationId })` |
| Reject invitation | `organization.rejectInvitation({ invitationId })` |
| Send invitation | `organization.inviteMember({ email, role, organizationId })` |

These call Better Auth's own endpoints at `/api/auth/organization/*` which handle member record creation and invitation status updates internally.

---

## Database Schema

Invitations use the `invitation` table (created by Better Auth's organization plugin):

```sql
invitation (
  id           TEXT PRIMARY KEY,       -- UUID v7
  email        TEXT NOT NULL,          -- Invited email address
  role         TEXT NOT NULL,          -- 'member' | 'admin' | 'owner'
  status       TEXT NOT NULL,          -- 'pending' | 'accepted' | 'rejected' | 'cancelled'
  organization_id TEXT NOT NULL,       -- FK → organization.id
  inviter_id   TEXT NOT NULL,          -- FK → user.id (who sent the invite)
  expires_at   TIMESTAMP NOT NULL,     -- 7 days from creation
  created_at   TIMESTAMP NOT NULL
)
```

### Invitation Statuses

| Status | Meaning |
|--------|---------|
| `pending` | Awaiting response, link is active |
| `accepted` | Invitee joined the organization |
| `rejected` | Invitee declined the invitation |
| `cancelled` | Invitation cancelled (not yet implemented in UI) |

---

## Sending Invitations

### API Endpoint

`POST /api/org/invite`

**Authentication:** Required. Caller must be `owner` or `admin` of the active organization.

**Request Body:**

```typescript
{
  email: string,   // Email address to invite
  role: string     // 'member' | 'admin'
}
```

**Behavior:**

1. Validates request body with Zod
2. Checks caller has `owner` or `admin` role via `checkOrgRole()`
3. Verifies the email is not already a member of the organization
4. Creates an `invitation` record with 7-day expiry
5. Sends invitation email via Resend with acceptance link
6. On email failure: rolls back by deleting the invitation record

**Email failure rollback:**

```typescript
const response = await resendInstance.emails.send({ ... })

if (response.error) {
  // Rollback: delete the invitation record
  await db.delete(invitation).where(eq(invitation.id, invitationId))
  throw createError({ statusCode: 500, statusMessage: 'Failed to send invitation email' })
}
```

**Response:**

```typescript
{
  success: true,
  data: {
    id: string,
    email: string,
    role: string,
    expiresAt: string
  }
}
```

### Frontend Usage

The invite form is in the organization members settings page. It calls `POST /api/org/invite` with the email and role.

---

## Invitation Acceptance Flow

### 1. Invitation Details Page

`GET /api/org/invitations/[id]` — public endpoint, no auth required.

Returns invitation details **and** whether the invitee already has an account:

```typescript
{
  success: true,
  data: {
    id: string,
    email: string,
    role: string,
    status: string,
    expiresAt: string,
    userExists: boolean,          // ← Key field: is this email registered?
    organization: {
      id: string,
      name: string,
      slug: string,
      logo: string | null
    },
    inviter: {
      name: string,
      email: string
    }
  }
}
```

The `userExists` field is determined by querying the `user` table:

```typescript
const existingUsers = await db
  .select({ id: user.id })
  .from(user)
  .where(eq(user.email, inv.email))
  .limit(1)

const userExists = existingUsers.length > 0
```

### 2. Smart Auth Redirect

The acceptance page (`app/pages/accept-invitation/[id].vue`) uses `userExists` to route the invitee to the correct auth page — **no choice is presented to the user**:

```typescript
function proceedToAuth() {
  const email = encodeURIComponent(invitation.value?.email || '')
  const redirect = encodeURIComponent(`/accept-invitation/${invitationId}`)

  if (invitation.value?.userExists) {
    router.push(`/signin?email=${email}&redirect=${redirect}`)
  } else {
    router.push(`/signup?email=${email}&redirect=${redirect}`)
  }
}
```

The sign in and sign up pages both pre-fill the email field from the `?email=` query param:

```typescript
// layers/auth/app/pages/signin/index.vue
const emailFromQuery = route.query.email as string | undefined
const state = reactive<Partial<Schema>>({
  email: emailFromQuery || undefined,
  ...
})
```

After authentication, the `?redirect=` query param returns the user to `/accept-invitation/[id]`.

### 3. Accepting or Declining the Invitation

The acceptance page calls Better Auth's native `organizationClient()` methods via `useAuth().organization`. These are fully handled by the Better Auth organization plugin — no custom server endpoints needed for accept/decline:

```typescript
// accept-invitation/[id].vue
const { organization } = useAuth()

async function acceptInvitation() {
  const { error } = await organization.acceptInvitation({ invitationId })
  if (error) throw new Error(error.message)
  router.push(`/${invitation.value.organization.slug}`)
}

async function declineInvitation() {
  const { error } = await organization.rejectInvitation({ invitationId })
  if (error) throw new Error(error.message)
  router.push('/')
}
```

Better Auth internally validates:
- User is authenticated
- Invitation is `pending` and not expired
- Logged-in user's email matches the invitation email

On success, Better Auth adds the user to the `member` table and updates the invitation status.

### 4. New User Signup (`/signup/invited`)

When `userExists = false`, the invitee is sent to `/signup/invited` — a **dedicated lightweight page** that only asks for what's needed to create an account:

- **Name** (required)
- **Email** (pre-filled, disabled — cannot be changed)
- **Password** + **Confirm Password**
- **No company fields** — the invitee is joining an existing org, not creating one

The `databaseHooks.user.create.after` in `server/utils/auth.ts` already handles the missing company fields gracefully:

```typescript
// Only creates an org if both fields are present
if (companyName && companySlug) {
  // create org + add as owner
}
// Otherwise just assigns a plan to the user directly
```

After signup, the user verifies their email, signs in, and is redirected back to `/accept-invitation/[id]` via the `?redirect=` query param.

---

## API Reference

### Custom Server Endpoints

#### `POST /api/org/invite`

| | |
|---|---|
| **Auth** | Required (owner or admin) |
| **Body** | `{ email: string, role: 'member' \| 'admin' }` |
| **Sends email** | Yes, via Resend |
| **Rollback** | Deletes invitation if email fails |

#### `GET /api/org/invitations/[id]`

| | |
|---|---|
| **Auth** | None (public) |
| **Returns** | Invitation details + `userExists: boolean` |
| **Errors** | 404 (not found), 410 (expired), 400 (already actioned) |

> **Note:** This is a thin custom wrapper over Better Auth's invitation data. The `userExists` field is the key addition — Better Auth's own `getInvitation` endpoint does not expose whether the invitee has an account, which is needed for the smart signin/signup redirect.

### Better Auth Organization Endpoints (used by frontend)

These are provided automatically by the `organization()` plugin and called via `useAuth().organization`:

| Method | HTTP Route | Description |
|--------|------------|-------------|
| `organization.acceptInvitation({ invitationId })` | `POST /api/auth/organization/accept-invitation` | Accept + create member record |
| `organization.rejectInvitation({ invitationId })` | `POST /api/auth/organization/reject-invitation` | Reject invitation |
| `organization.inviteMember(data)` | `POST /api/auth/organization/invite-member` | Send invitation (alternative to custom endpoint) |

---

## Middleware & Public Route Handling

The invitation acceptance page must be accessible to unauthenticated users. This requires configuration in two places.

### 1. Page Meta

```typescript
// app/pages/accept-invitation/[id].vue
definePageMeta({
  auth: false,   // Skip auth middleware for this page
  layout: false  // No layout wrapper (standalone page)
})
```

### 2. Route Middleware Configuration

Both global middlewares check for public routes. The `/accept-invitation` prefix is added to `publicPages` in `server/utils/runtimeConfig.ts`:

```typescript
auth: {
  publicPages: [
    '/signin', '/signup', '/pricing', '/upgrade',
    '/forgot-password', '/reset-password',
    '/accept-invitation',  // ← Added: allow unauthenticated access
    '/'
  ]
}
```

### 3. `auth.global.ts` — Route Matching Fix

The `isPublicRoute` helper was updated to support **dynamic route prefixes** (e.g., `/accept-invitation/[uuid]`):

```typescript
function isPublicRoute(path, localePath, publicPages) {
  return publicPages.some(route => {
    const localized = localePath(route)
    // Exact match
    if (path === route || path === localized) return true
    // Prefix match for dynamic child routes
    if (path.startsWith(route + '/') || path.startsWith(localized + '/')) return true
    return false
  })
}
```

Previously, this was an exact-match only, which meant `/accept-invitation/8e851ac8-...` would not match `/accept-invitation`.

### 4. `subscription.global.ts` — `auth: false` Respect

The subscription check middleware was updated to respect `auth: false` page meta and use the same prefix matching:

```typescript
export default defineNuxtRouteMiddleware(async (to) => {
  // Skip subscription check for pages that opt out of auth entirely
  if (to.meta?.auth === false) {
    return
  }

  const publicPages = runtimeConfig.public.auth.publicPages
  // Prefix match (not just exact match) for dynamic routes
  if (publicPages?.some(p => to.path === p || to.path.startsWith(p + '/'))) {
    return
  }

  // ... subscription validation
})
```

**Why this was the root cause:** Even though `auth.global.ts` correctly skipped the route (due to `auth: false`), `subscription.global.ts` ran independently and did not check `to.meta?.auth`. It then found the user was unauthenticated and redirected to `/signin`, producing the 302 response.

---

## Email Integration

Invitation emails are sent via **Resend** using the `resendInstance` exported from `server/utils/drivers.ts`.

### Email Template

```typescript
await resendInstance.emails.send({
  from: `${appName} <${appNotifyEmail}>`,
  to: email,
  subject: `You've been invited to join ${orgName}`,
  html: `
    <h2>You've been invited!</h2>
    <p>${inviterName} has invited you to join <strong>${orgName}</strong> as a <strong>${role}</strong>.</p>
    <p>
      <a href="${inviteLink}" style="...">Accept Invitation</a>
    </p>
    <p>This invitation expires on ${expiryDate}.</p>
    <p>If you didn't expect this invitation, you can safely ignore this email.</p>
  `
})
```

### Environment Variables

```env
NUXT_RESEND_API_KEY=re_...          # Resend API key
NUXT_APP_URL=https://app.example.com  # Used to construct invitation link
NUXT_PUBLIC_BRAND_NAME="Your brand"  # Shown in email "from" field
NUXT_APP_NOTIFY_EMAIL=noreply@example.com  # Sender address
```

---

## Security Considerations

### Email Ownership Validation

The accept and decline APIs enforce that the authenticated user's email matches the invitation's target email. This prevents:
- User A accepting an invitation sent to User B
- Unauthorized organization membership

```typescript
if (session.user.email !== inv.email) {
  throw createError({ statusCode: 403, statusMessage: 'This invitation is for a different email address' })
}
```

### Role Restrictions

Only `owner` and `admin` roles can send invitations. The `checkOrgRole()` helper enforces this:

```typescript
await checkOrgRole(event, ['owner', 'admin'])
```

### Invitation Expiry

All invitations expire after **7 days**. Expired invitations return a 410 Gone error:

```typescript
if (new Date(inv.expiresAt) < new Date()) {
  throw createError({ statusCode: 410, statusMessage: 'Invitation has expired' })
}
```

### Single-Use

Once accepted or rejected, an invitation cannot be used again. The status check prevents reuse:

```typescript
if (inv.status !== 'pending') {
  throw createError({ statusCode: 400, statusMessage: `Invitation has already been ${inv.status}` })
}
```

### Email Rollback

If the Resend API call fails after the invitation record is created, the record is deleted to keep the database consistent and prevent orphaned invitations.

---

## Key Files

| File | Purpose |
|------|---------|
| `server/api/org/invite.post.ts` | Send invitation + email via Resend |
| `server/api/org/invitations/[id].get.ts` | Get invite details + `userExists` (public endpoint) |
| `app/pages/accept-invitation/[id].vue` | Invitation UI — smart redirect, accept/decline via Better Auth |
| `layers/auth/app/pages/signup/invited.vue` | Lightweight signup for invited users (no company fields) |
| `layers/auth/app/composables/useAuth.ts` | Exposes `organization.acceptInvitation()` via `organizationClient()` |
| `server/utils/auth.ts` | Better Auth config: `organization()` plugin + `sendInvitationEmail` callback |
| `server/utils/orgHelpers.ts` | `checkOrgRole()`, `getActiveOrgId()` |
| `server/utils/drivers.ts` | Resend instance |
| `server/utils/runtimeConfig.ts` | `publicPages` list (includes `/accept-invitation`) |
| `layers/auth/app/middleware/auth.global.ts` | Route auth middleware (prefix matching for dynamic routes) |
| `layers/auth/app/middleware/subscription.global.ts` | Subscription check (respects `auth: false` page meta) |

---

## Related Documentation

- [Authentication](./01-authentication.md) — Session management, signin/signup flows
- [Middleware](./06-middleware.md) — Server and route middleware
- [Organization & Members](./01b-authorization.md) — RBAC and org roles
- [Configuration](./08-configuration.md) — Runtime config and environment variables
