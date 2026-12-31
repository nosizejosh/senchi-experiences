## 2026-12-29 — A gift card named the company, not the site (#1162)

| What happened | Why | Fix | Check |
|---|---|---|---|
| A buyer whose card's payment didn't match was told "82Brands has been told", a name guests don't know | `site-brand.test.ts` stops the site's name being written in code; nothing stopped a guest page naming the company that sells | The site's own voice: "I've been told and will put it right" | `seller-name.test.ts` (#1074) reads every guest page and what it draws; the company is named only in the legal lines it lists |
