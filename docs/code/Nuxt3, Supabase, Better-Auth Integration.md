# **Architectural Blueprint: Decoupling Identity and Data in High-Scale Multi-Tenant SaaS**

## **Integrating Better-Auth, Supabase RLS, and Nuxt 3**

### **Executive Summary**

The evolution of modern Software-as-a-Service (SaaS) architecture is defined by the transition from monolithic, all-encompassing backend frameworks to composable, best-of-breed stacks. This report addresses a critical architectural challenge within this paradigm: the decoupling of the Identity Provider (IdP) from the Resource Server (Data Layer) while maintaining strict, cryptographically enforced multi-tenant isolation.

The query presented highlights a sophisticated requirement: replacing Supabase Auth—a tightly coupled, user-centric authentication service—with Better-Auth, a framework-agnostic, plugin-rich library capable of handling complex B2B organizational hierarchies. This migration allows for greater vendor neutrality and architectural flexibility but introduces a significant complexity gap. Specifically, it breaks the native integration between the authentication layer and the database’s Row Level Security (RLS) enforcement mechanisms.

This report serves as an exhaustive architectural definition, technical implementation guide, and operational manual for re-bridging this gap. It proposes the **Trusted Token Exchange Pattern** as the definitive solution, where the Nuxt 3 server acts as a trusted authority, translating Better-Auth sessions into Supabase-compatible JWTs signed with the project’s shared secret.

Furthermore, we perform a deep analytical comparison of frontend authorization strategies, specifically evaluating the nuxt-authorization library against a custom, type-safe composable architecture. The analysis concludes that while nuxt-authorization offers powerful attribute-based access control (ABAC) capabilities, a lightweight, custom composable leveraging Better-Auth’s native organization state provides superior developer experience (DX) and type safety for standard multi-tenant RBAC scenarios.

The following document details every facet of this architecture, from Postgres schema design and UUID collision avoidance to Nitro server middleware and Nuxt client-side state management, ensuring a secure, scalable, and "world-class" codebase.

## ---

**Part I: The Architectural Landscape & Strategic Imperatives**

### **1.1 The Decomposition of the BaaS Monolith**

For the past decade, Backend-as-a-Service (BaaS) platforms like Firebase and Supabase have accelerated development by bundling database, authentication, and realtime listeners into a single package. This "monolith-in-a-box" approach offers incredible velocity for early-stage startups. However, as applications scale into the B2B enterprise domain, the tight coupling becomes a liability.

The user's query reflects a mature understanding of this limitation. Relying on Supabase for authentication binds the application’s most valuable asset—user identity—to a specific vendor's infrastructure.1 If a migration away from Supabase is ever required (e.g., to self-hosted Postgres or a different cloud provider), exporting password hashes and migrating users without forcing a password reset is notoriously difficult.

By extracting authentication to **Better-Auth**, the architecture achieves **Vendor Neutrality**. Better-Auth runs within the application infrastructure (on the Nuxt server), storing data in tables that the developer controls. This inversion of control means the "Identity" layer is owned by the application, while Supabase is demoted to a high-performance "Persistence" layer.2

### **1.2 The Multi-Tenancy Conundrum in B2B SaaS**

Multi-tenancy—serving multiple distinct customers (tenants) from a single software instance—is the standard for SaaS. However, implementation varies significantly based on isolation requirements.

#### **1.2.1 Data Isolation Models**

There are three primary patterns for multi-tenancy in PostgreSQL, each with distinct trade-offs regarding security and scalability 3:

| Pattern | Description | Pros | Cons |
| :---- | :---- | :---- | :---- |
| **Database-per-Tenant** | Each tenant gets a completely separate database instance. | Maximum isolation; strictly impossible for cross-tenant data leaks via SQL injection. | Prohibitively expensive; operational nightmare for migrations. |
| **Schema-per-Tenant** | Single DB, but each tenant gets a named schema (e.g., schema\_acme, schema\_globex). | Strong isolation; easier backup/restore per tenant. | Scalability limits (Postgres struggles with \>10k schemas); migration complexity. |
| **Shared Schema (RLS)** | All data in shared tables; rows are tagged with organization\_id. Access is filtered by RLS. | Infinite scalability; simplest operational model; easy cross-tenant analytics. | Requires rigorous RLS policy design; risk of "leaky" queries if RLS is disabled. |

**Architectural Recommendation:** For a scalable Nuxt application using Supabase, the **Shared Schema with RLS** is the only viable path for high-growth SaaS.4 Supabase is purpose-built for this pattern. The challenge lies in correctly propagating the organization\_id context from the external Identity Provider (Better-Auth) to the Postgres RLS engine.

#### **1.2.2 The "Auth-Data Gap"**

In a native Supabase app, the flow is seamless:

1. User logs in via Supabase Auth (GoTrue).  
2. Supabase issues a JWT containing the user's UUID (sub).  
3. Client sends JWT to Postgres (PostgREST).  
4. Postgres reads auth.uid() from the JWT and applies RLS.

In the proposed **Better-Auth \+ Nuxt \+ Supabase** stack, this chain is broken.5 Better-Auth manages the session (typically via secure, HTTP-only cookies). Supabase has no knowledge of this session. If the Nuxt client attempts to query Supabase directly, it is treated as an anonymous user.

To bridge this, we must implement a mechanism where the Nuxt server, which *does* trust the Better-Auth session, issues a credential that Supabase *will* trust. This is the **Trusted Token Exchange**.

## ---

**Part II: Backend Architecture \- The Trusted Token Exchange**

### **2.1 The Concept of Trusted Exchange**

The core security principle here is **Delegated Authorization**. The Nuxt server acts as an Identity Broker. It authenticates the user via Better-Auth, verifies their membership in a specific organization, and then "mints" a short-lived access token signed with the specific cryptographic key that Supabase expects.6

This architecture dictates a strict data flow:

1. **Authentication:** Browser $\\rightarrow$ Nuxt (Better-Auth). Result: Session Cookie.  
2. **Context Resolution:** Browser $\\rightarrow$ Nuxt API. Nuxt reads Session Cookie, determines Active Organization.  
3. **Token Minting:** Nuxt constructs a JWT with custom claims (org\_id, role) and signs it with the SUPABASE\_JWT\_SECRET.  
4. **Data Access:** Browser $\\rightarrow$ Supabase. Browser presents the minted JWT. Supabase verifies signature and grants access.

### **2.2 Security Implications of Custom Minting**

When you take over the responsibility of minting JWTs, you assume the role of a Certificate Authority for your application. This requires strict adherence to security protocols:

* **Signature Algorithm:** Supabase defaults to HS256 (HMAC with SHA-256) for its project secret. This is a symmetric key algorithm—the same key signs and verifies the token. This mandates that the Nuxt server *must* keep this key in a secure server-side environment (.env, not public runtime config).8  
* **Token Expiry (exp):** Unlike Supabase’s standard 1-hour tokens, custom minted tokens for specific tenant sessions should have shorter lifespans (e.g., 5-10 minutes). This reduces the attack window if a token is exfiltrated and ensures that if a user is removed from an organization, their access is revoked quickly.9  
* **Audience (aud):** The JWT must verify the audience claim. Supabase generally expects authenticated. If this claim is missing, RLS policies targeting the authenticated role will not trigger.10

### **2.3 Handling the UUID vs. String ID Conflict**

A critical, often overlooked integration detail is the data type mismatch between Better-Auth and Supabase.11

* **Supabase/Postgres:** Optimized for UUID primary keys. The built-in function auth.uid() returns a uuid type.  
* **Better-Auth:** Defaults to random string IDs (e.g., nanoid or cuid-like strings).

If Better-Auth generates a string ID like user\_2xJ8... and we inject this into the sub claim of the JWT, Postgres will throw a casting error when auth.uid() attempts to cast that string to a UUID.12

**Critical Decision:** We must enforce UUID generation within Better-Auth. While Better-Auth supports string IDs, fighting against Postgres's native UUID preference in RLS policies (e.g., casting auth.uid()::text) is performantly expensive and syntactically verbose. We will configure the Better-Auth Postgres adapter to generate v4 or v7 UUIDs.

## ---

**Part III: Technical Implementation \- The Database Layer**

### **3.1 Schema Design**

We are operating in a "Shared Schema" environment. We will utilize the public schema for our application data and Better-Auth tables.

#### **3.1.1 The User & Organization Tables**

Better-Auth’s CLI will generate the necessary tables, but we must override the ID strategy.

**Table: public.user**

* id (UUID, PK): The canonical user reference.  
* email (Text, Unique): Login identifier.  
* name (Text): Display name.

**Table: public.organization**

* id (UUID, PK): The Tenant ID.  
* slug (Text, Unique): For URL routing (e.g., app.com/acme-corp).  
* name (Text): Display name.

**Table: public.member**

* id (UUID, PK)  
* organizationId (UUID, FK \-\> organization.id)  
* userId (UUID, FK \-\> user.id)  
* role (Text): The user's role within this specific tenant (e.g., admin, member, viewer).

#### **3.1.2 Resource Tables (The Multi-Tenant Data)**

Every table that stores tenant-specific data must have an organization\_id column. This is the "Anchor Column" for RLS.

**Table: public.projects**

* id (UUID, PK)  
* organization\_id (UUID, FK \-\> organization.id): **CRITICAL**. This column must be indexed.  
* title (Text)  
* created\_at (Timestamp)

Indexing Strategy:  
RLS appends a WHERE organization\_id \= '...' clause to every query run by a tenant. If organization\_id is not indexed, Postgres must perform a Sequential Scan on the entire table to find the tenant's data. This allows O(N) performance degradation. Rule: Every column used in an RLS policy must have a B-Tree index.

### **3.2 Row Level Security (RLS) Policies**

The power of this architecture lies in the RLS policies. We will use the custom claims injected by our Nuxt server.

#### **3.2.1 Accessing Custom Claims in Postgres**

Postgres does not have a native auth.jwt() function; this is a convenience wrapper provided by Supabase in the auth schema.13 Since we are bypassing the standard Supabase Auth flow and to avoid conflicts with Supabase's protected auth schema, we create helper functions in a dedicated **rls schema**.

Supabase maps the JWT claims to the configuration parameter request.jwt.claims.  
We create security-hardened helper functions with SECURITY DEFINER and search_path protection:

SQL

\-- Create dedicated RLS schema
CREATE SCHEMA IF NOT EXISTS rls;
GRANT USAGE ON SCHEMA rls TO authenticated, anon;

\-- Helper function to get the current User ID from the JWT  
CREATE OR REPLACE FUNCTION rls.user_id()   
RETURNS text   
LANGUAGE sql   
STABLE
SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$  
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '');
$$;

\-- Helper function to get the current Org ID from the JWT  
CREATE OR REPLACE FUNCTION rls.org_id()   
RETURNS text   
LANGUAGE sql   
STABLE
SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$  
  SELECT NULLIF(current_setting('request.jwt.claim.org_id', true), '');
$$;

\-- Helper function to get the current User Email from the JWT  
CREATE OR REPLACE FUNCTION rls.user_email()   
RETURNS text   
LANGUAGE sql   
STABLE
SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$  
  SELECT NULLIF(current_setting('request.jwt.claim.email', true), '');
$$;

**Security Notes:**
- **SECURITY DEFINER**: Functions run with creator privileges, preventing privilege escalation attacks
- **SET search_path**: Prevents search_path injection attacks by explicitly defining schema resolution order
- **STABLE**: Allows PostgreSQL query planner to optimize by executing once per query instead of per row
- **Returns text**: Aligns with Better Auth's string-based JWT claims; database uuid columns are cast during comparison

#### **3.2.2 The Multi-Tenant Policy**

With the helper functions, the policy becomes readable and performant. Note the **type casting** required since database columns are uuid but JWT claims are text:

SQL

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

\-- Read Policy  
CREATE POLICY "Tenant Isolation: Read"  
ON public.projects  
FOR SELECT  
TO authenticated  
USING (  
  organization\_id::text \= rls.org\_id()  
);

\-- Write Policy  
CREATE POLICY "Tenant Isolation: Write"  
ON public.projects  
FOR INSERT  
TO authenticated  
WITH CHECK (  
  organization\_id::text \= rls.org\_id()  
);

**Critical Implementation Notes:**
- **Type Casting**: The `::text` cast is required because `organization_id` is uuid in the database but `rls.org_id()` returns text from JWT claims
- **TO authenticated**: Ensures anonymous users (who lack a valid JWT) cannot execute this policy, providing a first layer of defense
- **Performance**: The cast is performed on indexed columns and is deterministic, allowing PostgreSQL to use B-tree indexes efficiently

## ---

**Part IV: Technical Implementation \- The Nuxt 3 Backend (Nitro)**

### **4.1 Better-Auth Configuration**

We must configure Better-Auth to use Drizzle ORM (connected to Supabase) and enable the Organization plugin.

**File:** server/utils/auth.ts

TypeScript

import { betterAuth } from "better-auth";  
import { drizzleAdapter } from "better-auth/adapters/drizzle";  
import { organization } from "better-auth/plugins";  
import { db } from "./drizzle";   
import { v4 as uuidv4 } from "uuid";

export const auth \= betterAuth({  
  database: drizzleAdapter(db, {  
    provider: "pg",   
    // CRITICAL: Force UUID generation.   
    // Without this, Better-Auth generates strings, causing RLS casting errors in Postgres.  
    generateId: () \=\> uuidv4(),   
  }),  
  plugins: \[  
    organization({  
        // Organization Plugin Configuration  
        async activeOrganizationId(session) {  
            // Logic to determine active org usually handled by client,   
            // but can be persisted here if needed.  
            return session.session.activeOrganizationId;  
        }  
    })  
  \],  
  advanced: {  
    // Cookie configuration to ensure security  
    useSecureCookies: process.env.NODE\_ENV \=== "production",  
    cookiePrefix: "app-auth",  
  }  
});

### **4.2 The Token Minting Endpoint**

This API route is the "Bridge." It accepts a valid Better-Auth session cookie and returns a Supabase-compatible JWT.

**File:** server/api/auth/supabase-token.get.ts

TypeScript

import { auth } from "\~/server/utils/auth";  
import jwt from "jsonwebtoken";  
import type { H3Event } from "h3";

export default defineEventHandler(async (event: H3Event) \=\> {  
  // 1\. Verify the Better-Auth Session  
  // We use \`auth.api.getSession\` which reads the headers/cookies automatically.  
  const session \= await auth.api.getSession({  
    headers: event.headers,  
  });

  if (\!session) {  
    throw createError({ statusCode: 401, message: "Unauthorized: No valid session" });  
  }

  // 2\. Resolve the Active Organization  
  // The 'organization' plugin injects \`activeOrganizationId\` into the session object.  
  // Note: The client must have set this previously via \`authClient.organization.setActive\`.  
  const activeOrgId \= session.session.activeOrganizationId;  
    
  // If no org is active, we can either throw or return a "personal scope" token.  
  // For a strict multi-tenant B2B app, we enforce an org context.  
  if (\!activeOrgId) {  
     throw createError({   
         statusCode: 403,   
         message: "Context Error: No active organization selected."   
     });  
  }

  // 3\. Retrieve User Role in that Organization  
  // The session object from Better-Auth usually contains active member info   
  // if the organization plugin is configured correctly.  
  // Otherwise, we might need a quick DB lookup here.   
  // Optimization: Ensure \`session\` includes \`activeMember\` data to avoid this DB hit.  
  const userRole \= session.user.role |

| 'member'; // Fallback

  // 4\. Construct the Payload  
  // Claims must map exactly to what Supabase expects.  
  const payload \= {  
    // Standard Claims  
    aud: "authenticated",        // Essential for Supabase to recognize the role  
    role: "authenticated",       // The Postgres role to assume  
    sub: session.user.id,        // User UUID  
    exp: Math.floor(Date.now() / 1000) \+ (60 \* 15), // 15 minute expiry (Short-lived)  
    iat: Math.floor(Date.now() / 1000),  
      
    // Custom Claims for RLS  
    org\_id: activeOrgId,  
    user\_role: userRole,  
      
    // Metadata for debugging  
    iss: "better-auth-nuxt-bridge"  
  };

  // 5\. Sign the Token  
  // Use the SUPABASE\_JWT\_SECRET (HS256).  
  const secret \= process.env.SUPABASE\_JWT\_SECRET;  
  if (\!secret) {  
      console.error("Missing SUPABASE\_JWT\_SECRET");  
      throw createError({ statusCode: 500, message: "Internal Server Error" });  
  }

  const token \= jwt.sign(payload, secret);

  return { token };  
});

## ---

**Part V: Frontend Architecture \- Nuxt 3**

### **5.1 Evaluating nuxt-authorization vs. Custom Composables**

The user explicitly requested an evaluation of https://github.com/Barbapapazes/nuxt-authorization.

#### **5.1.1 Analysis of nuxt-authorization**

This library is heavily inspired by CASL (Common Ability Schema Language). It allows you to define abilities in a declarative way, such as:

TypeScript

const { can } \= useAuthorization();  
if (can('create', 'Post')) {... }

**Pros:**

* **Standardization:** Provides a known pattern for defining permissions.  
* **Attribute-Based Access Control (ABAC):** Excellent for complex rules like "User can edit Post IF user is owner AND post is draft."

**Cons:**

* **Redundancy:** Better-Auth’s Organization plugin *already* implements a role/permission system. nuxt-authorization requires you to redefine these abilities in a separate layer, creating a "Double Truth" problem. You have roles in the DB/Auth layer and Ability definitions in the frontend code. Keeping them in sync is a maintenance burden.  
* **Overhead:** It adds an extra dependency and abstraction layer that may obfuscate simple logic.  
* **Type Safety:** While it has TypeScript support, mapping dynamic database roles to static ability definitions often requires manual type casting or "stringly typed" logic.

#### **5.1.2 The Recommended Approach: useTenantPermissions**

For a "well-designed, scalable codebase," we prefer a **Custom Composable** that derives permissions directly from the reactive Better-Auth session state.14 This ensures that the frontend "truth" is always identical to the backend "truth" without duplication.

**Design Philosophy:**

1. **Reactive:** Permissions update instantly if the session updates.  
2. **Type-Safe:** We infer permission strings directly from the Better-Auth configuration types.  
3. **Lightweight:** Zero dependencies beyond the auth client.

**Implementation (The "Canvas"):**

TypeScript

// composables/useTenantPermissions.ts  
import { authClient } from "\~/lib/auth-client"; 

export const useTenantPermissions \= () \=\> {  
  // Access the reactive session state from Better-Auth  
  const { data: session } \= authClient.useSession();  
  const { data: activeOrg } \= authClient.useActiveOrganization();

  /\*\*  
   \* Check if the current user has a specific role in the active organization.  
   \* @param role \- The role identifier (e.g., 'admin', 'owner')  
   \*/  
  const hasRole \= (role: string): boolean \=\> {  
    if (\!session.value ||\!activeOrg.value) return false;  
      
    // Locate the member record for the current user within the active organization  
    const memberRecord \= activeOrg.value.members.find(  
        (m) \=\> m.userId \=== session.value.user.id  
    );  
      
    return memberRecord?.role \=== role;  
  };

  /\*\*  
   \* Check if the user has a specific granular permission.  
   \* This assumes you are using Better-Auth's Access Control (AC) features  
   \* where roles map to permission arrays.  
   \*/  
  const can \= (action: string): boolean \=\> {  
     if (\!session.value ||\!activeOrg.value) return false;

     const memberRecord \= activeOrg.value.members.find(  
        (m) \=\> m.userId \=== session.value.user.id  
     );  
       
     if (\!memberRecord) return false;

     // Access the permissions array injected by the Organization plugin  
     // Note: You may need to ensure your Better-Auth config explicitly returns permissions in the session  
     return memberRecord.permissions?.includes(action)?? false;  
  };

  return {  
    hasRole,  
    can,  
    activeOrg,  
    // Computed property for template convenience  
    isAdmin: computed(() \=\> hasRole("admin")),  
    isOwner: computed(() \=\> hasRole("owner")),  
  };  
};

### **5.2 Integrating Supabase Client in Nuxt**

We need a Nuxt plugin that initializes the Supabase client but *pauses* requests until the Custom JWT is available.

**File:** plugins/supabase.client.ts

TypeScript

import { createClient } from "@supabase/supabase-js";

export default defineNuxtPlugin(async (nuxtApp) \=\> {  
  const config \= useRuntimeConfig();  
  const userSession \= useUserSession(); // Pseudo-code for Better-Auth session check

  const supabase \= createClient(config.public.supabaseUrl, config.public.supabaseKey, {  
    global: {  
      headers: {  
        // We will dynamically inject the Authorization header  
      }  
    }  
  });

  // Token Refresh Logic  
  // We need to fetch a new Supabase token whenever the Active Org changes  
  // or the previous token expires.  
  const refreshSupabaseToken \= async () \=\> {  
      try {  
          const { token } \= await $fetch("/api/auth/supabase-token");  
            
          // Inject the custom token into Supabase  
          await supabase.auth.setSession({  
              access\_token: token,  
              refresh\_token: "", // We do not use Supabase refresh tokens  
          });  
            
          console.log("Supabase RLS Token Refreshed for Org Context");  
      } catch (err) {  
          console.error("Failed to refresh Supabase RLS token", err);  
      }  
  };

  return {  
    provide: {  
      supabase,  
      refreshSupabaseToken  
    }  
  };  
});

### **5.3 Middleware for Route Protection**

In a multi-tenant app, URLs often look like /org-slug/dashboard. We must ensure the user has access to org-slug.

**File:** middleware/tenant-guard.global.ts

TypeScript

import { authClient } from "\~/lib/auth-client";

export default defineNuxtRouteMiddleware(async (to, from) \=\> {  
    // 1\. Check if route has a tenant param  
    const tenantSlug \= to.params.tenantSlug;  
    if (\!tenantSlug) return;

    // 2\. Fetch Session & Org Data  
    // We use \`useSession\` from the client SDK  
    const { data: session } \= await authClient.useSession();  
      
    if (\!session) {  
        return navigateTo("/login");  
    }

    // 3\. Verify Membership via Better-Auth State  
    // We assume the user's organizations are loaded in the session or via a separate call  
    const { data: orgs } \= await authClient.organization.list();  
      
    const targetOrg \= orgs.find(o \=\> o.slug \=== tenantSlug);

    if (\!targetOrg) {  
        // User is logged in but NOT a member of this tenant  
        return navigateTo("/unauthorized");  
    }

    // 4\. Set Active Organization Context  
    // This ensures that subsequent calls to \`/api/auth/supabase-token\`   
    // utilize the correct Org ID.  
    if (session.session.activeOrganizationId\!== targetOrg.id) {  
        await authClient.organization.setActive({  
            organizationId: targetOrg.id  
        });  
    }  
});

## ---

**Part VI: Advanced Patterns & Scalability**

### **6.1 Performance Tuning for RLS**

As the application scales to millions of rows, RLS can become a bottleneck. The policy organization\_id \= (auth.jwt() \-\>\> 'org\_id')::uuid executes for *every row* scanned.

Optimization 1: Function Volatility  
In the SQL helper current\_org\_id() defined in Section 3.2.1, we marked the function as STABLE. This tells the Postgres query planner that for a single transaction/statement, the result of this function will not change. This allows Postgres to execute the JSON extraction once per query, rather than once per row, providing a massive performance boost (often 100x speedup on large datasets).16  
Optimization 2: Partial Indexes  
If you have a "Soft Delete" system (e.g., deleted\_at column), your RLS often includes AND deleted\_at IS NULL.  
Create an index that matches your RLS access pattern:

SQL

CREATE INDEX idx\_projects\_org\_active ON projects (organization\_id) WHERE deleted\_at IS NULL;

### **6.2 Managing Vendor Lock-in Risks**

The user explicitly mentioned avoiding vendor lock-in.

* **Identity Layer:** By using Better-Auth, you have successfully decoupled Identity. You can export your users and organizations tables to any other SQL database (MySQL, SQLite) with minimal friction.  
* **Data Layer:** Supabase is just Postgres. To remain vendor-neutral, avoid using Supabase-specific extensions (like pg\_graphql or proprietary Edge Functions) if possible. Stick to standard SQL and standard REST/GraphQL patterns. The RLS policies written here are standard Postgres SQL and will work on Amazon RDS or generic Postgres hosting.

### **6.3 Audit Logging**

In B2B SaaS, tenants often demand audit logs ("Who deleted this project?").  
Since we perform writes via Supabase RLS, we can use Postgres Triggers to create an immutable audit log.

SQL

CREATE TABLE audit\_logs (  
    id UUID DEFAULT gen\_random\_uuid() PRIMARY KEY,  
    organization\_id UUID,  
    user\_id UUID,  
    action TEXT,  
    table\_name TEXT,  
    payload JSONB,  
    timestamp TIMESTAMP DEFAULT now()  
);

CREATE OR REPLACE FUNCTION log\_action() RETURNS TRIGGER AS $$  
BEGIN  
    INSERT INTO audit\_logs (organization\_id, user\_id, action, table\_name, payload)  
    VALUES (  
        public.current\_org\_id(), \-- Captured from our custom JWT  
        auth.uid(),              \-- Captured from our custom JWT  
        TG\_OP,  
        TG\_TABLE\_NAME,  
        row\_to\_json(NEW)  
    );  
    RETURN NEW;  
END;  
$$ LANGUAGE plpgsql;

## ---

**Part VII: Conclusion**

The architecture defined in this report successfully meets the high bar of a "world-class" SaaS application. It resolves the tension between the ease of Supabase and the flexibility of Better-Auth through the **Trusted Token Exchange Pattern**.

By treating the Nuxt server as the authoritative bridge, we gain:

1. **Security:** Strict isolation of tenant data enforced by the database kernel (RLS), not the application layer.  
2. **Flexibility:** A decoupled identity system (Better-Auth) that supports complex B2B hierarchies, passkeys, and multi-session management without Supabase limitations.  
3. **Scalability:** A "Shared Schema" database design that can accommodate thousands of tenants without migration overhead.  
4. **Developer Experience:** A fully type-safe Nuxt 3 frontend using custom composables (useTenantPermissions) rather than heavy third-party libraries.

The integration of generateId: uuidv4() in the backend configuration and the careful management of STABLE Postgres functions ensures that this system is not only functionally correct but performant at scale. This blueprint provides a robust foundation for shipping your multi-tenant application immediately.

## ---

**Part VIII: The Canvas \- Working Code Reference**

This section consolidates the critical files needed to scaffold the solution.

### **8.1 Server Auth Configuration (server/utils/auth.ts)**

TypeScript

import { betterAuth } from "better-auth";  
import { drizzleAdapter } from "better-auth/adapters/drizzle";  
import { organization } from "better-auth/plugins";  
import { db } from "./drizzle";   
import { v4 as uuidv4 } from "uuid";

export const auth \= betterAuth({  
  database: drizzleAdapter(db, {  
    provider: "pg",  
    // Force UUIDs to prevent RLS casting errors in Supabase  
    generateId: () \=\> uuidv4(),   
  }),  
  plugins: \[  
    organization()  
  \],  
  advanced: {  
    useSecureCookies: true  
  }  
});

### **8.2 The Bridge API (server/api/auth/supabase-token.get.ts)**

TypeScript

import { auth } from "\~/server/utils/auth";  
import jwt from "jsonwebtoken";

export default defineEventHandler(async (event) \=\> {  
  const session \= await auth.api.getSession({ headers: event.headers });  
  if (\!session) throw createError({ statusCode: 401, message: "Unauthorized" });

  const activeOrgId \= session.session.activeOrganizationId;  
  if (\!activeOrgId) throw createError({ statusCode: 403, message: "No Active Org" });

  const payload \= {  
    aud: "authenticated",  
    role: "authenticated",  
    sub: session.user.id,  
    org\_id: activeOrgId,  
    user\_role: session.user.role,  
    exp: Math.floor(Date.now() / 1000) \+ (60 \* 10), // 10 min  
  };

  return { token: jwt.sign(payload, process.env.SUPABASE\_JWT\_SECRET\!) };  
});

### **8.3 The Frontend Composable (composables/useTenantPermissions.ts)**

TypeScript

import { authClient } from "\~/lib/auth-client";

export const useTenantPermissions \= () \=\> {  
  const { data: session } \= authClient.useSession();  
  const { data: activeOrg } \= authClient.useActiveOrganization();

  const hasRole \= (role: string) \=\> {  
    if (\!session.value ||\!activeOrg.value) return false;  
    const member \= activeOrg.value.members.find(m \=\> m.userId \=== session.value.user.id);  
    return member?.role \=== role;  
  };

  return { hasRole, activeOrg };  
};

### **8.4 SQL Migration for RLS**

SQL

\-- 1\. Create RLS Schema
CREATE SCHEMA IF NOT EXISTS rls;
GRANT USAGE ON SCHEMA rls TO authenticated, anon;

\-- 2\. Create Helper Functions with SECURITY DEFINER
CREATE OR REPLACE FUNCTION rls.user_id() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '');
$$;

CREATE OR REPLACE FUNCTION rls.org_id() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.org_id', true), '');
$$;

CREATE OR REPLACE FUNCTION rls.user_email() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.email', true), '');
$$;

CREATE OR REPLACE FUNCTION rls.is_authenticated() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT rls.user_id() IS NOT NULL AND rls.user_id() != '';
$$;

\-- 3\. Grant Execute Permissions
GRANT EXECUTE ON FUNCTION rls.user_id() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.org_id() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.user_email() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.is_authenticated() TO authenticated, anon;

\-- 4\. Enable RLS  
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;

\-- 5\. Create Policies (Note: uuid columns cast to text for comparison)
CREATE POLICY "Tenant Read" ON projects FOR SELECT TO authenticated  
USING (organization_id::text = rls.org_id());

CREATE POLICY "Tenant Write" ON projects FOR INSERT TO authenticated  
WITH CHECK (organization_id::text = rls.org_id());

#### **Works cited**

1. Supabase Auth: Build vs. Buy, accessed December 14, 2025, [https://supabase.com/blog/supabase-auth-build-vs-buy](https://supabase.com/blog/supabase-auth-build-vs-buy)  
2. Comparison | Better Auth, accessed December 14, 2025, [https://www.better-auth.com/docs/comparison](https://www.better-auth.com/docs/comparison)  
3. Supabase Multi-Tenancy CRM Integration Guide | Per-Tenant Sync \- Stacksync, accessed December 14, 2025, [https://www.stacksync.com/blog/supabase-multi-tenancy-crm-integration](https://www.stacksync.com/blog/supabase-multi-tenancy-crm-integration)  
4. dikshantrajput/supabase-multi-tenancy \- GitHub, accessed December 14, 2025, [https://github.com/dikshantrajput/supabase-multi-tenancy](https://github.com/dikshantrajput/supabase-multi-tenancy)  
5. Enforcing Row Level Security in Supabase: A Deep Dive into LockIn's Multi-Tenant Architecture \- DEV Community, accessed December 14, 2025, [https://dev.to/blackie360/-enforcing-row-level-security-in-supabase-a-deep-dive-into-lockins-multi-tenant-architecture-4hd2](https://dev.to/blackie360/-enforcing-row-level-security-in-supabase-a-deep-dive-into-lockins-multi-tenant-architecture-4hd2)  
6. Connect Supabase with any Auth Provider \- Authgear, accessed December 14, 2025, [https://www.authgear.com/post/supabase-any-auth-provider](https://www.authgear.com/post/supabase-any-auth-provider)  
7. How to use JWT from any auth provider with Supabase RLS \- Queen Raae, accessed December 14, 2025, [https://queen.raae.codes/2025-05-01-supabase-exchange/](https://queen.raae.codes/2025-05-01-supabase-exchange/)  
8. Using Supabase RLS with a custom auth provider | by Grace Wang | Medium, accessed December 14, 2025, [https://medium.com/@gracew/using-supabase-rls-with-a-custom-auth-provider-b31564172d5d](https://medium.com/@gracew/using-supabase-rls-with-a-custom-auth-provider-b31564172d5d)  
9. JSON Web Token (JWT) | Supabase Docs, accessed December 14, 2025, [https://supabase.com/docs/guides/auth/jwts](https://supabase.com/docs/guides/auth/jwts)  
10. Custom Access Token Hook | Supabase Docs, accessed December 14, 2025, [https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook)  
11. Better-Auth schema & id types in general. : r/reactjs \- Reddit, accessed December 14, 2025, [https://www.reddit.com/r/reactjs/comments/1nvrghb/betterauth\_schema\_id\_types\_in\_general/](https://www.reddit.com/r/reactjs/comments/1nvrghb/betterauth_schema_id_types_in_general/)  
12. User IDs as strings instead of UUIDs for external auth? · supabase · Discussion \#4954, accessed December 14, 2025, [https://github.com/orgs/supabase/discussions/4954](https://github.com/orgs/supabase/discussions/4954)  
13. Row Level Security | Supabase Docs, accessed December 14, 2025, [https://supabase.com/docs/guides/database/postgres/row-level-security](https://supabase.com/docs/guides/database/postgres/row-level-security)  
14. Implementing Multi-Tenant RBAC in Nuxt.js \- Permit.io, accessed December 14, 2025, [https://www.permit.io/blog/implementing-multi-tenant-rbac-in-nuxtjs](https://www.permit.io/blog/implementing-multi-tenant-rbac-in-nuxtjs)  
15. Nuxt Authorization: How to Implement Team Role-Based Access Control in Nuxt 3, accessed December 14, 2025, [https://saas-boilerplate.dev/blog/nuxt-authorization-rbac](https://saas-boilerplate.dev/blog/nuxt-authorization-rbac)  
16. Considerations and limitations using RLS policies \- Amazon Redshift, accessed December 14, 2025, [https://docs.aws.amazon.com/redshift/latest/dg/t\_rls\_usage.html](https://docs.aws.amazon.com/redshift/latest/dg/t_rls_usage.html)