<script setup lang="ts">
/** The guide, /guide (#1128, D514): the way in, at the area with most to book. Not there while System → Atlas has it off */
definePageMeta({ layout: 'guest', auth: false })
const area = await useGuideArea('/api/guide')
</script>

<template>
  <GuideWay :area="area" />
</template>
