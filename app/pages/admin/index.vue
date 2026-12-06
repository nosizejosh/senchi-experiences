<script setup lang="ts">
/**
 * /admin: the auth middleware sends members on to their first organisation
 * (D30). This page shows only for a signed-in person with no organisation;
 * a tester is sent on to the Test Lab (D64).
 */
useHead({ title: 'Back office' })
const { data: tester } = await useFetch('/api/lab/me', { default: () => null, onResponseError: () => {} })
if (tester.value) await navigateTo('/lab')
</script>

<template>
  <div class="min-h-screen flex items-center justify-center p-6">
    <UCard class="max-w-md">
      <h1 class="text-lg font-semibold text-highlighted mb-2">
        You're not in an organisation yet
      </h1>
      <p class="text-sm text-muted mb-4">
        The back office opens once someone invites you to their organisation. Ask the person who invited you, or 82Brands, to send the invitation again.
      </p>
      <UButton to="/" variant="outline" label="Go to the guest site" />
    </UCard>
  </div>
</template>
