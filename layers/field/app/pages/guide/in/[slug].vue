<script setup lang="ts">
/** One area's guide, /guide/in/<area> (#1128, D514) */
definePageMeta({ layout: 'guest', auth: false })
const area = await useGuideArea(`/api/guide/in/${encodeURIComponent(String(useRoute().params.slug))}`)
</script>

<template>
  <GuideWay :area="area" />
</template>
