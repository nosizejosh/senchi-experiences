## 2026-12-27 — A box changed the amount as it was left (#1069)

| What happened | Why | Fix | Check |
|---|---|---|---|
| A quote typed as 1,235 became 1,240, a net rate of 120.50 became 121 and a refund of GH₵176.01 became 176, with nothing said | `UInputNumber` rounds what is typed to its `step` when the box is left, counting from `min`, and the step is 1 when none is given. The step was meant for the + and − buttons | `:step-snapping="false"` on amounts and stepped boxes, with two decimals shown so the box never reads finer than what is saved: the buttons keep their step, and `min` and `max` still hold. Where only steps, whole cedis or whole percents are kept, the box says so | `vue-traps.test.ts` reads every page's boxes; `price-change-check.mjs` types into a rate and a quote as a person does, since `fill()` with a round number never showed it |
