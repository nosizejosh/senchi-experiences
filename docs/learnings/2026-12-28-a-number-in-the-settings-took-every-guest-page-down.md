## 2026-12-28 — A number in the settings took every guest page down (#1176)

| What happened | Why | Fix | Check |
|---|---|---|---|
| With `NUXT_PUBLIC_SUPPORT_WHATSAPP=233242706972`, as `.env.example` shows it, every guest page answered 500. Found by chance; nothing had set it, so the default in code hid it | Nuxt reads each runtime setting as JSON when the server starts: a value in digits alone arrives as a number, and the header's link called `.replace` on it. `process.env` always gives text | `whatsappLink()` makes text of it first | The smoke test sets the number in digits and looks for it on the pages; `contact-whatsapp.test.ts`. A setting that could be all digits, or `true`, read from `useRuntimeConfig()`: `String()` it |
