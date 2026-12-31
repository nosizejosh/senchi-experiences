<script setup lang="ts">
/**
 * When and who, in one line (#827, D352): the nights and the people a page
 * is showing, and one tap to change them in the slide-up sheet
 * (`WhenWhoSheet`, loaded with that tap). On the Stays door it stands for
 * every stay; with `stay`, for that one, by its own rates and weekend.
 */
const props = defineProps<{
  modelValue: WhenWho
  /** A stay's own page: its slug, and its name for the sheet's heading */
  stay?: string
  name?: string
  /** That stay's own weekend nights (0 = Sunday); the platform's otherwise */
  weekendNights?: number[] | null
  /** The Stays door asks where, too (#1270, D470) */
  where?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [v: WhenWho] }>()
const open = ref(false)
const { to } = useTrip()
const route = useRoute()
/*
 * A tap before the page woke up isn't lost: until then this is an ordinary form, which opens the same page
 * with `?when=open`, and that opens the sheet.
 */
const kept = computed(() => Object.entries({ ...route.query, date: props.modelValue.date, nights: String(props.modelValue.nights), ...whoQuery(props.modelValue) }).filter(([k, v]) => k !== 'when' && typeof v === 'string') as Array<[string, string]>)
onMounted(() => {
  if (route.query.when !== 'open') return
  open.value = true
  const { when: _when, ...rest } = route.query
  void navigateTo({ path: route.path, query: rest }, { replace: true })
})
</script>

<template>
  <div>
  <form :action="route.path" @submit.prevent="open = true">
    <input v-for="[k, v] in kept" :key="k" type="hidden" :name="k" :value="v">
    <button type="submit" name="when" value="open" class="opener" aria-haspopup="dialog" data-when-who>
      <span class="min-w-0 flex-1">
        <span v-if="where" class="mb-0.5 flex items-center gap-2 text-base font-extrabold leading-snug" data-to-line>
          <svg class="flex-none text-ds-primary" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>
          {{ toName(to) }}
        </span>
        <span class="block text-base font-extrabold leading-snug"><span aria-hidden="true">{{ rangeWords(modelValue) }}</span><span class="sr-only">{{ rangeWords(modelValue, 'to') }}</span></span>
        <span class="block text-sm text-ds-ink-muted">{{ nightsCount(modelValue.nights) }}, {{ whoWords(modelValue) }}</span>
      </span>
      <span class="text-sm font-bold underline underline-offset-2">Change</span>
    </button>
  </form>
  <!-- Outside the form: the sheet has one of its own -->
  <LazyWhenWhoSheet v-if="open" :now="modelValue" :stay="stay" :name="name" :weekend-nights="weekendNights" :where="where" @chose="emit('update:modelValue', $event)" @close="open = false" />
  </div>
</template>

<style scoped>
.opener { display: flex; align-items: center; gap: 0.75rem; width: 100%; min-height: 60px; padding: 0.5rem 1.25rem 0.5rem 1.125rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-l); background: var(--ds-surface-raised); color: var(--ds-ink); text-align: left; }
.opener:hover { border-color: var(--ds-ink); }
.opener:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
