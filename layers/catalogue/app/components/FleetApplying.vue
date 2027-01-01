<script setup lang="ts">
/** On a car owner's cars while they are still applying (#1120): what these are for, and the way back */
import { canEditApplication, type ApplicationStatus } from '../../../shared/shared/utils/orgApplication'

const props = defineProps<{ slug: string, status: ApplicationStatus }>()
const words = computed(() => canEditApplication(props.status) ? 'They go to 82Brands with your application. Guests see nothing until we\'ve said yes.' : props.status === 'submitted' ? '82Brands is reading your application. You can add papers, and change the cars again once you have an answer.' : 'Your application is closed, so these can\'t be changed.')
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-elevated p-4 text-sm">
    <p class="max-w-prose">
      {{ words }}
    </p>
    <UButton :to="`/admin/${slug}/apply?step=left`" icon="i-lucide-chevron-left" label="Your application" color="neutral" variant="outline" />
  </div>
</template>
