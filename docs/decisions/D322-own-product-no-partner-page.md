## 2026-12-24 — D322: A host's own product names the host without linking a partner page

- **Decision (#750):** where a product's supplier is the organisation that sells it, the host's name is plain text, it has no link to `/partners/<host>`, its breadcrumb has no partner step, and the addresses that must stay (the public API's `partner.url`, JSON-LD's brand or provider) point at the site's home page.
- **Why:** a host that isn't a partner has no partner page, so the link answered 404. A host that is a partner too keeps its page in the sitemap, the llms files and `/api/v1/partners`; only its own products don't link to it.
- **Sitemap and llms.txt:** a host that isn't a partner is left out of their partner lists.
- **The public API** keeps every field (additive within v1): only the address changes, and `/api/v1/partners` still lists the host.
- **Replaces:** nothing.
