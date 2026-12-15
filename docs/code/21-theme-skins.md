# 21 Theme skins (#25)

How a theme's look reaches the page. Layer: `layers/themes`. TRD: Front end, "Themes as tokens".

## Tokens

Each theme in `seeds/themes.json` carries eight look tokens: `background`, `surface`, `ink`, `accent`, `accentInk`, `headingFont`, `bodyFont`, `radius`; and a motion mood, `motion` (#113, `code/37-motion-and-media.md`), which `useThemeSkin()` writes as `data-motion` and `--m-*` variables. The seed loader copies them into `theme.tokens` (`code/20`).

`layers/themes/shared/utils/themeSkin.ts` (auto-imported in the app and on the server):

| Function | Does |
| --- | --- |
| `safeTokens(tokens)` | Keeps only plain `#RRGGBB` colours, `rem`/`px` sizes and font names of letters and digits; anything else becomes the default look. The values end up in a `style` attribute, so this is what stops a bad token injecting CSS |
| `themeCssVars(tokens)` | The variables: ours (`--theme-bg`, `--theme-surface`, `--theme-ink`, `--theme-muted`, `--theme-accent`, `--theme-accent-ink`, `--theme-border`, `--theme-radius`, `--theme-font-heading`, `--theme-font-body`) and Nuxt UI's (`--ui-bg`, `--ui-text*`, `--ui-primary`, `--ui-text-inverted`, `--ui-border*`, `--ui-radius`) |
| `themeStyle(tokens)` | The same as one `style` string |
| `contrastRatio(a, b)`, `mix(a, b, share)` | WCAG contrast; sRGB mixing (as CSS `color-mix`) |

Muted text and borders are mixed in code rather than with `color-mix()` in CSS, so the tests can prove their contrast. `MUTED_INK_SHARE` (0.78) keeps muted text at AA or better on every theme's background and surface.

Because Nuxt UI reads only variables, one switch re-skins every button, badge, card and input. No component needs theme-specific code.

## Applying a theme

- **Whole page:** `useThemeSkin({ slug, tokens })` in a guest page. It sets `data-theme`, `data-mode="guest"` and the variables on `<html>` during server rendering, so the first paint has the theme's look and nothing flashes. Pass `null` for the default look, which is the design system's guest mode (docs/code/25).
- **Part of a page:** `<ThemeScope :slug :tokens>` wraps its content in an element carrying the variables (previews, cards in a theme picker).
- **Styling inside a theme:** Tailwind utilities read the variables: `bg-theme-bg`, `bg-theme-surface`, `text-theme-ink`, `text-theme-muted`, `bg-theme-accent`, `text-theme-accent-ink`, `border-theme-border`, `rounded-theme`, `font-heading`. Headings `h1`–`h4` inside a theme take the heading font automatically (`app/assets/css/main.css`).

## Fonts

Every font a theme names is listed in `layers/themes/nuxt.config.ts` (`fonts.families`). `@nuxt/fonts` downloads them at build and serves them from `/_fonts` on our own domain, so guests make no requests to Google. A theme may use at most two families (`tests/unit/seeds/themes.test.ts`). A new font must be added to that list, or the test fails.

## API (public, platform content only)

| Route | Returns |
| --- | --- |
| `GET /api/themes` | Bookable and interest-list themes, in order, with safe tokens, tagline and summary. Cached 5 minutes |
| `GET /api/themes/:slug` | One theme's page data: tokens, wording and FAQs (`content`), bundle labels, add-ons, upsell rule, preset slug. Hidden or unknown is 404. Cached 5 minutes |

No prices: they come from the pricing engine (slice 2). Nothing tenant-owned or guest-related is returned (D24, D27). The smoke test checks both routes, the 404, and that a plain user gets 404 on System → Themes.

## System → Themes

`/admin/82brands/system/themes` (sys-admins only) draws every theme with its own tokens, with the contrast of text, muted text and button labels, and opens each in the theme editor (#124, `code/41-theme-editor.md`, `docs/manual/07-themes.md`).

## Tests

`tests/unit/themes/theme-skin.test.ts` checks:
- unsafe values never reach the style string;
- Nuxt UI's variables follow the tokens;
- text, muted text and button labels pass AA on every theme;
- every theme font is self-hosted.

**Body font (D54).** Guest pages set body text in the phone's own font (`html[data-mode='guest']` overrides `--font-sans` in `app/assets/css/main.css`); `--theme-font-body` is still produced by `themeSkin()` but guest pages don't use it. Headings use `--theme-font-heading`.
