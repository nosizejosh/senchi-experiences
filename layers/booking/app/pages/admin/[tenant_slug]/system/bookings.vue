<script setup lang="ts">
/**
 * System → Bookings (#657, D267, D270): how long places are held while a
 * guest pays, the bookings one contact may keep waiting, the group size that
 * asks for a quote, how far ahead people can book, departures are made and
 * closed dates are listed, and when Today calls a quote request late or shows
 * a balance coming due. Sys-admins only (the server's System guard refuses
 * everyone else, D27); saving needs two-step sign-in and a reason, and
 * applies to bookings made from then on. Below it, the platform's partner
 * answer window (#658, D271), which each host may change for its own in
 * Settings → Booking rules, as it may in-stay ordering's (#66, D310). Last, the bounds of what a company and a team
 * trip can be given (#663, D273): allowance and budget, a rate card's
 * length, credit's terms and limits.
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
    <AdminRuleSettings group="partner-answers" />
    <AdminRuleSettings group="in-stay" />
    <AdminRuleSettings group="companies" />
  </div>
</template>
