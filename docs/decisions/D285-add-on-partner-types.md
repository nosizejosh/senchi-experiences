## 2026-12-24 — D285: Four partner types for the occasions' add-ons

**Decision:** #94. A partner can be a photographer, branded banners, food trays or laundry, beside the six types before and Other. One list (`layers/catalogue/shared/utils/partnerTypes.ts`) feeds the routes, both back-office pickers and the words guests read; `partner_profile_type_check` lists the same values, and `partner-types.test.ts` fails if they differ. No partners or products are seeded: themes' add-ons stay listed as waiting (`addOnsWithoutPartner`) until a partner signs and its rate is in writing.

**Nothing promised before it's sold:** the Romantic weekend and Team day out FAQs no longer offer a photographer or a branded banner, and the public theme API names an add-on only once its product is published. Put the words back with the product.

**Migration:** the check is dropped and added back with the longer list (`0083_addon_partner_kinds.sql`, one transaction, 5 s lock timeout). It only widens what is accepted, so code from before it keeps working. The migration guard flags any dropped constraint (D173), so the pull request needs Josh's `destructive-migration-approved` label.

**Why:** the themes already offer these add-ons; recording a signed supplier as "Other" would leave guests reading "Partner" and the host unable to tell them apart.

**Replaces:** the seven-type list of #28 (D3's launch partners).
