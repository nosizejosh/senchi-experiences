# 37 Motion and media (#113, D95)

How guest pages move, what an occasion's hero shows, and the guest's own Data and motion choices. Concept boards: the "Motion and media (#113)" row on the Direction C canvas (https://claude.ai/artifact/5oo6ptpayghAjjMLQGUJJv).

## Motion moods

`layers/themes/shared/utils/motion.ts`:

| Mood | Occasions | Arrives | Rises, tilt | One by one | Tap | Buzz | Booked |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `lively` | birthday or anniversary, graduation, homecoming | 420 ms, overshoots a little | 24 px, 4° | 90 ms | 93% | 12 ms | confetti |
| `easy` | lake day-out, romantic weekend, stay by the Volta, wellness, honeymoon; pages without an occasion | 600 ms, glides to a stop | 16 px, 1.5° | 120 ms | 97% | 8 ms | ripple |
| `crisp` | team day-out, business trip | 240 ms | 8 px, none | 50 ms | 97% | 10 ms | stamped check |
| `still` | funeral weekend, and any quiet occasion (`isQuiet`) | 200 ms, fades only | none | none | colour only | none | words only |

- The mood is `tokens.motion` in `seeds/themes.json` (checked by `safeTokens`, default `easy`). `motionOf(slug, tokens)` makes quiet occasions Still whatever the tokens say.
- `useThemeSkin()` writes `data-motion` and the variables (`--m-dur`, `--m-ease`, `--m-rise`, `--m-tilt`, `--m-stagger`, `--m-press`) on `<html>`; `:root` in `app/assets/css/main.css` has Easy's values for pages without a theme.
- Utilities in `main.css`: `m-arrive` (rises into place; set `--i` on siblings to arrive one after another) and `m-press` (shrinks while pressed). The occasion page's postcard settles with the mood's time, ease, rise and tilt. The chat start's tiles use both.
- `useBuzz()` (`layers/themes/app/composables/useGuestPrefs.ts`) vibrates with `buzzPattern(mood, kind)`: once for a pick or a keep, twice for a booking. Only where `navigator.vibrate` exists (Android; iPhones have none), only if the guest hasn't turned it off, never on Still pages. Browsers ignore a vibration without a recent tap, so the booking's buzz comes only when the guest got there by tapping.
- **Booked moment:** `layers/booking/app/components/BookedMoment.vue`, over the trip hub's pass, the first time this phone sees the booking confirmed (`confirmed`, `balance_due`, `paid`; codes kept in local storage `senchi:celebrated`, the last 30). Decorative and `aria-hidden`; the pass's headline is what screen readers hear. Gone after 2.4 s; never shown with less motion.

## A signature moment for each occasion (#360, D297)

One small thing of the occasion's own, on top of its mood. `layers/themes/shared/utils/signature.ts` has the shapes; `BookedMoment.vue` moves them over the pass with the mood's moment, so they load only then and play once.

| Occasion | Its moment | Where |
| --- | --- | --- |
| Lake day-out | rings on the water where the hero is tapped | the occasion page (`rippleOnTap()`, `tapWater()` in `[theme].vue`) |
| Graduation | caps in the air | the pass, once booked (this and all below) |
| Anniversary or birthday | balloons let go | |
| Diaspora homecoming | a plane coming in | |
| Romantic weekend | two hearts meeting | |
| Honeymoon | two rings linking | |
| A stay by the Volta | the moon and the first stars | |
| Wellness reset | one slow breath (a leaf) | |
| Team day-out | the team gathering at the stamp | |
| Business trip | a case tag swinging by the stamp | |
| Funeral weekend, and any quiet occasion | none | |

- An occasion added in System → Themes has its mood's moment alone until it gets a line in `signature.ts` (the unit test asks for one for each seeded occasion).
- Decoration only: `aria-hidden`, takes no taps, gone in under 2.4 s, off with less motion (the phone's or the guest's).
- Write `animation-duration` and the rest out in full. The build's minifier turns an `animation` shorthand with no name into `none`, and the pieces sit still in the production build only.

## Moving between pages

`experimental.viewTransition` adds Nuxt's client plugin. `app.viewTransition` is off; `app/middleware/shell-switch.global.ts` turns it on for a navigation from one guest page to another, so the back office changes page at once. Nuxt skips it when the phone asks for less motion. In `main.css` the transition takes the mood's time and ease, and has no animation with Data and motion's Less motion.

The occasion page's hero carries `view-transition-name: oc-<slug>`. A postcard takes the same name only when tapped (`useMorphSlug()`, and set on the element in the click so the browser's picture of the old page has it), so no page ever has two of one name, which would make the browser skip the transition; coming back, the card the page grew from takes it again and the hero shrinks into it. Quiet occasions never take it, so their page just fades in. Arriving from the postcard, the hero doesn't settle in as well (`no-settle`). Pressed, a postcard shrinks to the mood's `--m-press` (its own scoped rule, as its hover lift would hide `m-press`); a quiet one only changes colour.

## The hero's media

`layers/themes/shared/utils/themeMedia.ts`: `cleanThemeMedia(content.media)` keeps a photo (`src`, `alt` 3–200 characters, optional `credit`) and a clip (`src` ending `.mp4` or `.webm`, 2–15 `seconds`, default 6) only when the links are `https:` or under `/media/`; a clip needs a photo. `GET /api/themes/:slug` returns it as `media`. `heroMode()` picks:

- `drawn`: no photo, or Light on data. The drawn postcard, as before.
- `photo`: the photo behind the name with a scrim for the words, drifting 6% over 18 s (not on quiet occasions, not with less motion). A photo that fails to load, even before the page's script arrives, gives way to the drawing.
- `clip`: the photo plus **See it move**. `HeroClip.vue` loads only after the tap, plays muted and looping (once only with less motion), pauses when scrolled away and plays again when back; **Pause** removes it. Never on quiet occasions.

Where the files go: a theme's own media is `media` in its `seeds/themes.json` record (the seed copies it into `theme.content`). Files of our own go in `public/media/<photoSet>/` in the same pull request: Nitro serves only files that were there at build time. Until real photos come (#50), `seeds/stock-photos.json` → `themeHeroes` gives eight occasions a stock photo; the seed adds it only where the theme names none and only before `stockUntil`, and content is rewritten from the repository on every seed, so it goes by itself.

## Data and motion

`useGuestPrefs()` reads the guest's choices once per page load into shared state, and writes the cookie `senchi_prefs` (a year, `SameSite=Lax`) only when a switch is flipped, so a first visit sets no cookie (D59): `light`, `less`, `buzz`. Unset follows the phone: `Save-Data: on` on the request, or `navigator.connection.saveData` after loading, turns Light on data on; the phone's Less motion always wins (CSS media query). The guest layout writes `data-light` and `data-less-motion` on `<html>` from the first paint. `DataMotionSheet.vue` (a `<dialog>`, loaded when the footer's **Data and motion** is tapped) has the three switches.

- **Light on data:** the hero draws; the trip card (`/t/<token>`) shows the occasion's colour instead of its cover; `ProductPhoto` shows its slot's drawing; `PhotoGallery` shows the drawing with "Photos are off to save data. Show N photos" (which shows them on that page only).
- **Less motion:** `html[data-less-motion]` ends every animation and transition at once (`main.css`), loops stop after one round, and page transitions don't move.

## Checks

- `tests/unit/themes/motion.test.ts`: moods, quiet is Still, every seeded theme names a mood `safeTokens` keeps, the variables, the buzz.
- `tests/unit/themes/theme-media.test.ts`: unsafe or incomplete media leaves the drawing; the hero modes; stock heroes only for real themes, none for the funeral weekend.
- `scripts/flow-check.mjs` (smoke test): a first visit sets no cookie; the funeral weekend is Still; the home page names no postcard at rest; a postcard grows into its page in one transition that ran (not skipped), with the same name and no second settle; the server draws `/lake-day-out`'s hero photo and, when it can't load, the drawing takes its place (skipped once stock heroes end); Data and motion's switches reach `<html>` and survive a reload.
- `tests/unit/themes/signature.test.ts` and `scripts/signature-check.mjs` (smoke test): one moment for each seeded occasion and none for quiet ones; every piece moves, is seen and ends unseen; once only; none with less motion.
