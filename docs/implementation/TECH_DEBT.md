# Technical Debt

## Auth Layer Structure

**Status**: ✅ **CLOSED - Won't Fix**

**Original Issue**: Auth-related server files are in `server/utils/auth.ts` instead of `layers/auth/server/utils/auth.ts`.

**Decision**: Keep current structure.

**Rationale**:
1. **Better Auth docs explicitly support** `server/utils/auth.ts` as a valid location
2. **Nuxt Layers merge server directories** - `layers/auth/server/` would merge with root `server/`, so moving files provides no isolation benefit
3. **Database schema is shared** - The subscription table references the user table, creating potential circular dependencies if split across layers
4. **Auth is foundational infrastructure** - Unlike feature layers (billing, dashboard), auth configuration is app-level and other layers depend on it
5. **High risk, low reward** - Moving would require 20+ import updates with risk of breaking authentication

**Current Structure** (Acceptable):
```
server/
├── utils/
│   └── auth.ts              # Better Auth configuration (app-level)
└── database/
    └── schema/
        └── auth.ts          # Auth database schema (shared)

layers/auth/
└── app/                     # Client-side auth (pages, composables, components)
```

**Why This Works**:
- Auth layer has client-side code in `layers/auth/app/`
- Server-side auth config is correctly at app level since it configures the entire auth system
- Billing layer (truly self-contained) correctly lives in `layers/billing/`
- No architectural violations - this is a valid Nuxt pattern

**Reviewed**: 2026-01-08

---

## Notes

- Billing layer structure is correct (already in `layers/billing/`)
- Auth layer structure reviewed and deemed acceptable
- Original concern was based on strict interpretation of layers architecture
- Practical considerations favor current structure
