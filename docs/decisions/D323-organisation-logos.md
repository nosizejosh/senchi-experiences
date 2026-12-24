# D323: An uploaded organisation logo is kept by us and served publicly (#751)

**Date:** 24 Dec 2026

**Decision.** A logo chosen in Settings → Organizations is sent to the server, drawn again as WebP (fitted in 512 px, hidden data gone), kept in the private store and served at `/api/org-logo/<org>/<logo>`. That address is public, so an invitation can show it before sign-in. Only the owner uploads, and only once 82Brands has approved the business (#68): until then anyone may sign up, so we host nothing public for them. A link set as a logo before still works; a new `blob:` or `data:` address is refused.

**Why.** The page saved a `blob:` address only its own tab could read.

**Replaces.** Nothing.
