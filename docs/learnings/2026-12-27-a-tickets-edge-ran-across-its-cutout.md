## 2026-12-27 — A ticket's edge ran across its cutout (#1072)

| What happened | Why | Fix | Check |
|---|---|---|---|
| On occasion pages the card's border ran straight across each notch, from the day the page was built; the planner's pass had notches and the booking and group passes had none | No shared ticket: four files each drew their own, and the design system described only a filled ticket on a tint, so an outlined one was improvised from a bordered card and two half-clipped circles | One component, `DsTicket`, whose notch is a real hole and whose outline goes round it; every pass gets notches | `tests/unit/themes/ticket.test.ts`: no other file hangs a circle on an edge, half-clips one or draws a dashed stub edge |
| The smoke test failed on every pull request after the ticket fix merged (#1079) | A smoke step grepped the occasion page for `class="ticket"`; the shared component renders `class="ds-ticket ticket"`. The change's own search covered `scripts/` and `tests/`, not `.github/workflows/` | The step greps for the new markup | When markup or a class changes, search `.github/` too, and run the smoke step that reads that page |
