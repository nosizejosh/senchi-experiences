---
title: "Themes: checking a theme's look"
order: 7
audience: [sys-admin]
---

# 7 Themes: checking a theme's look

**Who:** 82Brands staff (sys-admins).

The guest site changes its colours, fonts and corners to match the occasion a guest picks, such as Lake day-out or Funeral weekend. Each theme's look is a short list of values kept with its wording in `seeds/themes.json`.

## See every theme

System → **Themes**. Each card is drawn in that theme's own look: heading and body fonts, background, the main button and the outline button. Underneath are three contrast figures:

| Figure | Means | Needs |
| --- | --- | --- |
| Text | Main text on the background | 4.5 or more |
| Muted | Secondary text (summaries, notes) on the background | 4.5 or more |
| Button | Button label on the button colour | 4.5 or more |

4.5 is the WCAG AA minimum for reading. The build refuses a theme below it, so a figure under 4.5 here means something is wrong; report it.

Bookable themes show **Bookable**. Interest-list themes show **Interest list**: their pages take sign-ups but no bookings (D2).

## Change a theme's look or wording

Ask the Site chat. The change goes into `seeds/themes.json` by pull request. When you merge it, the themes reload automatically, and the guest pages show it within about five minutes (they are cached).

**Voice.** Occasion wording speaks as "I", like a travel buddy ("Tell me the date…", "I hold your place when you pay"), never "we" (D36, the design system's Voice section). Guests' own questions keep "we" ("Can we add something special?"). Wording about who sells the trip stays plain: "82Brands books on your behalf as booking agent." The funeral weekend stays short and calm.
