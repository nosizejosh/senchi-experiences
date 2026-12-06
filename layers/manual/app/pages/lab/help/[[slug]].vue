<script setup lang="ts">
/**
 * Help in the Test Lab (#332, D91): testers' manual pages (D92). The server
 * refuses /lab/** to anyone who isn't a tester (D64).
 */
const route = useRoute()
const slug = computed(() => (route.params.slug as string | undefined) || undefined)
</script>

<template>
  <div class="mx-auto max-w-6xl p-4 sm:p-6">
    <UButton to="/lab" variant="ghost" icon="i-lucide-arrow-left" label="Test Lab" class="-ml-2" />
    <ManualView :key="`${slug}|${route.query.for ?? ''}`" base="/lab/help" :slug="slug" />
  </div>
</template>
