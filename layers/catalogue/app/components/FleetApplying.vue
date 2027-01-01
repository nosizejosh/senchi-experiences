<script setup lang="ts">
/** On a car owner's cars while they are still applying (#1120): what these are for, and the way back */
import { canEditApplication, type ApplicationStatus } from '../../../shared/shared/utils/orgApplication'

const props = defineProps<{ slug: string, status: ApplicationStatus, canEdit: boolean, canPaper: boolean }>()
const closed = computed(() => canEditApplication(props.status) ? !props.canEdit : props.status === 'submitted' && !props.canPaper)
const words = computed(() => closed.value ? 'These go with your application to 82Brands. They can\'t be changed just now.' : canEditApplication(props.status) ? 'They go to 82Brands with your application. Guests see nothing until we\'ve said yes.' : props.status === 'submitted' ? '82Brands is reading your application. You can add papers, and change the cars again once you have an answer.' : 'Your application is closed, so these can\'t be changed.')
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-elevated p-4 text-sm">
    <p class="max-w-prose">
      {{ words }}
    </p>
    <UButton :to="`/admin/${slug}/apply?step=${canEdit ? 'cars' : 'left'}`" icon="i-lucide-chevron-left" label="Your application" color="neutral" variant="outline" />
  </div>
</template>
