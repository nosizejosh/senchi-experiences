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

## Moving between pages

`experimental.viewTransition` adds Nuxt's client plugin; `app.viewTransition: true` turns it on for every route. Nuxt skips it when the phone asks for less motion. In `main.css` the transition takes the mood's time and ease on guest pages, and has no animation in the back office or with Data and motion's Less motion.

`OccasionPostcard` and the occasion page's hero carry `view-transition-name: oc-<slug>`, so the tapped card grows into the hero; quiet occasions have no name, so their page just fades in. Arriving that way, the hero doesn't settle in as well (`no-settle`). Two visible elements with the same name make the browser skip the transition, so a page shows each occasion's postcard once.

## The hero's media

`layers/themes/shared/utils/themeMedia.ts`: `cleanThemeMedia(content.media)` keeps a photo (`src`, `alt` 3–200 characters, optional `credit`) and a clip (`src` ending `.mp4` or `.webm`, 2–15 `seconds`, default 6) only when the links are `https:` or under `/media/`; a clip needs a photo. `GET /api/themes/:slug` returns it as `media`. `heroMode()` picks:

- `drawn`: no photo, or Light on data. The drawn postcard, as before.
- `photo`: the photo behind the name with a scrim for the words, drifting 6% over 18 s (not on quiet occasions, not with less motion). A photo that fails to load, even before the page's script arrives, gives way to the drawing.
- `clip`: the photo plus **See it move**. `HeroClip.vue` loads only after the tap, plays muted and looping, pauses when scrolled away and plays again when back; **Pause** removes it. Never on quiet occasions.

Where the files go: a theme's own media is `media` in its `seeds/themes.json` record (the seed copies it into `theme.content`). Files of our own go in `public/media/<photoSet>/` in the same pull request: Nitro serves only files that were there at build time. Until real photos come (#50), `seeds/stock-photos.json` → `themeHeroes` gives eight occasions a stock photo; the seed adds it only where the theme names none and only before `stockUntil`, and content is rewritten from the repository on every seed, so it goes by itself.

## Data and motion

`useGuestPrefs()` keeps the guest's choices in the cookie `senchi_prefs` (a year, `SameSite=Lax`): `light`, `less`, `buzz`. Unset follows the phone: `Save-Data: on` on the request, or `navigator.connection.saveData` after loading, turns Light on data on; the phone's Less motion always wins (CSS media query). The guest layout writes `data-light` and `data-less-motion` on `<html>` from the first paint. `DataMotionSheet.vue` (a `<dialog>`, loaded when the footer's **Data and motion** is tapped) has the three switches.

- **Light on data:** the hero draws; `ProductPhoto` shows its slot's drawing; `PhotoGallery` shows the drawing with "Photos are off to save data. Show N photos" (which shows them on that page only).
- **Less motion:** `html[data-less-motion]` ends every animation and transition at once (`main.css`), loops stop after one round, and page transitions don't move.

## Checks

- `tests/unit/themes/motion.test.ts`: moods, quiet is Still, every seeded theme names a mood `safeTokens` keeps, the variables, the buzz.
- `tests/unit/themes/theme-media.test.ts`: unsafe or incomplete media leaves the drawing; the hero modes; stock heroes only for real themes, none for the funeral weekend.
- `scripts/flow-check.mjs` (smoke test): the funeral weekend is Still; a postcard grows into its page in one transition with the same name and no second settle; a hero photo that can't load gives way to the drawing; Data and motion's switches reach `<html>` and survive a reload.
