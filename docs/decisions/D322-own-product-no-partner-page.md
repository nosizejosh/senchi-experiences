## 2026-12-24 — D322: A host's own product names the host without linking a partner page

- **Decision (#750):** where a product's supplier is the organisation that sells it, the host's name is plain text, `/partners/<host>` is left out of the sitemap and llms.txt, and the addresses that must stay (the public API's `partner.url`, JSON-LD's brand or provider) point at the site's home page.
- **Why:** a host isn't a partner, so the link answered 404.
- **The public API** keeps every field (additive within v1): only the address changes, and `/api/v1/partners` still lists the host.
- **Replaces:** nothing.
