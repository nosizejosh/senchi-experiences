<script setup lang="ts">
/**
 * The terms tick on the booking page (#358, D85): for a booking an assistant
 * made, the person agrees to the booking terms here before their first
 * payment, as they would in the Book sheet. The booking's own terms line,
 * each stop with its own terms, the full terms and who sells it.
 */
import { AGREE_TERMS } from '../../../themes/shared/utils/wording'
defineProps<{
  /** The booking's cancellation terms in one line (termsLine) */
  terms: string
  /** Stops with their own terms (D75, D84) */
  own: Array<{ product: string, label: string, line: string }>
  seller: string
  /** For the checkbox's id; two can be on the page, one shown at a time */
  idFor: string
  /** "Tick the box…", shown under the box and read with it */
  problem?: string | null
  /** Until the page's script is running, so a tick can't be undone by it arriving (slow 3G) */
  disabled?: boolean
}>()
const agreed = defineModel<boolean>({ default: false })
const box = ref<HTMLInputElement | null>(null)
defineExpose({ focus: () => box.value?.focus() })
</script>

<template>
  <div class="terms-agree mt-3">
    <p class="text-sm">
      Before you pay, check the day and agree to the booking terms.
    </p>
    <label class="agree mt-2.5" :for="idFor">
      <input :id="idFor" ref="box" v-model="agreed" type="checkbox" :disabled="disabled" :aria-invalid="problem ? 'true' : undefined" :aria-describedby="problem ? `${idFor}-problem` : undefined">
      <span>{{ AGREE_TERMS }}<template v-if="terms">: {{ terms }}</template></span>
    </label>
    <p v-if="problem" :id="`${idFor}-problem`" class="indent mt-1.5 text-sm font-semibold text-ds-danger">
      {{ problem }}
    </p>
    <ul v-if="own.length" class="indent mt-2 space-y-1 text-sm">
      <li v-for="o in own" :key="o.product">
        {{ o.label }} has its own terms: {{ o.line }}
      </li>
    </ul>
    <p class="indent mt-2 text-[0.8125rem]">
      <NuxtLink to="/terms" class="font-semibold underline underline-offset-2">Read the booking terms</NuxtLink>. Sold by {{ seller }}; each partner runs their part.
    </p>
  </div>
</template>

<style scoped>
.agree { display: flex; align-items: flex-start; gap: 0.625rem; font-size: 0.875rem; }
.indent { padding-left: 2rem; }
.agree input { width: 1.375rem; height: 1.375rem; margin: 0; flex: none; accent-color: var(--theme-accent); }
</style>
