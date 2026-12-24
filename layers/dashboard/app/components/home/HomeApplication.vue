<script setup lang="ts">
/** Home for a business that signed itself up, until 82Brands approves it (#68, D291): where its application stands and the one thing to do next */
import { applicationWords, type ApplicationKind, type ApplicationStatus } from '../../../../shared/shared/utils/orgApplication'

const props = defineProps<{ slug: string, status: ApplicationStatus, kind: ApplicationKind }>()
const w = computed(() => applicationWords(props.kind, props.status))
const action = computed(() => props.status === 'draft' ? 'Start your application' : props.status === 'changes' ? 'Read our note and change it' : 'Open your application')
</script>

<template>
  <UCard class="max-w-xl">
    <div class="flex flex-col items-start gap-3">
      <UBadge :color="w.color" variant="subtle" :label="w.label" />
      <h2 class="text-xl font-semibold text-highlighted">
        {{ w.title }}
      </h2>
      <p class="text-sm text-muted">
        {{ w.text }}
      </p>
      <UButton :to="`/admin/${slug}/apply`" :label="action" :variant="status === 'draft' || status === 'changes' ? 'solid' : 'outline'" :color="status === 'draft' || status === 'changes' ? 'primary' : 'neutral'" />
    </div>
  </UCard>
</template>
