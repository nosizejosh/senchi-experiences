<script setup lang="ts">
/** What's new in the Test Lab (#333, D93): what to test again comes first */
</script>

<template>
  <div class="mx-auto max-w-3xl p-4 sm:p-6">
    <div class="flex items-center justify-between">
      <UButton to="/lab" variant="ghost" icon="i-lucide-arrow-left" label="Test Lab" class="-ml-2" />
      <HelpButton lab />
    </div>
    <ManualWhatsNewView />
  </div>
</template>
