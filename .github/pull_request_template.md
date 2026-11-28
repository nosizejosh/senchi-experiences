## Summary

<!-- One sentence: what does this change do? -->

## Type

- [ ] Feature
- [ ] Bug fix
- [ ] Refactor / tech debt
- [ ] Docs / config only

## Decisions

- [ ] Decision logged in `docs/decisions.md`? (Required when this changes schema, seeds, pricing, policies or payments, or differs from the PRD or TRD.)
- Which PRD or TRD section does this change? <!-- e.g. PRD › Data model; TRD › Payments; none -->

## Checklist

- [ ] `npm run build` passes locally
- [ ] `npm run test:run` passes (119 baseline)
- [ ] No `.env` values or secrets committed
- [ ] No browser-side payment state changes (`The browser never marks anything paid`)
- [ ] New env vars added to `.env.example`
- [ ] Paystack amounts are in **pesewas** (integer, GHS × 100)

## Testing notes

<!-- How was this tested? What edge cases were checked? -->
