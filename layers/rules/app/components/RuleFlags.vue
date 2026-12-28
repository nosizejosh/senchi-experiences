<script setup lang="ts">
/**
 * The banners the rules have up (#1089, D449): a freeze on hiring and
 * spending, or a stop rule met, at the top of every System page until the
 * number is back inside its limit or somebody takes it down in System → Rules.
 */
interface Flag { id: string, rule: string, title: string, says: string, why: string[], since: string }
const route = useRoute()
const { data } = await useFetch<Flag[]>('/api/admin/playbooks/flags', { key: 'rule-flags', default: () => [] })
</script>

<template>
  <div v-if="data.length" class="space-y-2 px-4 pt-4" data-rule-flags>
    <UAlert v-for="f in data" :key="f.id" color="warning" variant="subtle" icon="i-lucide-octagon-alert" :title="`${f.title} (${f.rule})`">
      <template #description>
        <p>{{ f.says }}</p>
        <p class="mt-1">{{ f.why.join(' ') }} <NuxtLink :to="`/admin/${route.params.tenant_slug}/system/rules`" class="underline">Open Rules</NuxtLink></p>
      </template>
    </UAlert>
  </div>
</template>
