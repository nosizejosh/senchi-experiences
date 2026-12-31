<script setup lang="ts">
/**
 * System → Bookings (#657, D267, D270): how long places are held while a
 * guest pays, the bookings one contact may keep waiting, how far ahead people
 * can book, departures are made and closed dates are listed. Sys-admins only (the server's System guard refuses
 * everyone else, D27); saving needs two-step sign-in and a reason, and
 * applies to bookings made from then on. Below it, the platform's group size
 * that asks for a quote and Today's two windows (#674, D295), and its partner
 * answer window (#658, D271), which each host may change for its own in
 * Settings → Booking rules, as it may in-stay ordering's (#66, D310). Then how far the
 * percents agreed with a partner can go (#1084), and when ratings from
 * guests open and show (#742, D334). Last, the bounds of what a company and a team
 * trip can be given (#663, D273): allowance and budget, a rate card's
 * length, credit's terms and limits; and what happens to a refund under
 * GH₵1 (#981, D390).
 * docs/manual/04-platform-switches.md#bookings-and-holds
 */
</script>

<template>
  <div class="space-y-4 p-4">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Bookings</h1>
      <p class="max-w-3xl text-sm text-muted">
        The numbers every booking runs on. Each occasion's deposit, balance days and refunds are set on the occasion (Themes).
      </p>
    </div>
    <AdminRuleSettings group="booking" />
    <AdminRuleSettings group="host-bookings" />
    <AdminRuleSettings group="partner-answers" />
    <AdminRuleSettings group="partner-schedule" />
    <AdminRuleSettings group="partner-percents" />
    <AdminRuleSettings group="channels" />
    <AdminRuleSettings group="in-stay" />
    <AdminRuleSettings group="ratings" />
    <AdminRuleSettings group="review-replies" />
    <AdminRuleSettings group="companies" />
    <AdminRuleSettings group="refunds" />
  </div>
</template>
