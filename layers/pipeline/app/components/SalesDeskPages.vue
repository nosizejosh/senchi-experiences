<script setup lang="ts">
/** The pages a person pastes for the Sales desk to read (#1096, D471): each its address and its words. What was typed stays until it has been read */
import { publicUrl, SALES_PAGES } from '../../shared/utils/salesDesk'

const props = defineProps<{ busy: boolean, name: string }>()
const emit = defineEmits<{ read: [pages: Array<{ url: string, text: string }>] }>()
const open = defineModel<boolean>('open', { required: true })
const blank = () => ({ url: '', text: '' })
const pages = ref([blank()])
const given = computed(() => pages.value.filter(p => p.url.trim() || p.text.trim()))
const ready = computed(() => given.value.length > 0 && given.value.every(p => publicUrl(p.url) && p.text.trim().length >= SALES_PAGES.minChars && p.text.trim().length <= SALES_PAGES.maxChars))
const urlProblem = (p: { url: string }) => p.url.trim() && !publicUrl(p.url) ? 'A public web address, like https://example.com/about' : undefined
const textProblem = (p: { text: string }) => p.text.trim().length > SALES_PAGES.maxChars ? `${p.text.trim().length.toLocaleString('en-GB')} characters: the most is ${SALES_PAGES.maxChars.toLocaleString('en-GB')}` : undefined
defineExpose({ clear: () => { pages.value = [blank()] } })
</script>

<template>
  <UModal v-model:open="open" :title="`Read about ${props.name}`" description="Open their public pages in your browser, such as About us, News or Careers. Select the words, copy them and paste them here with the page's address." :ui="{ content: 'max-w-2xl' }">
    <template #body>
      <form id="sales-pages" class="space-y-5" @submit.prevent="emit('read', given)">
        <fieldset v-for="(p, i) in pages" :key="i" class="space-y-2">
          <legend class="flex w-full items-center justify-between gap-2 text-sm font-medium text-highlighted">
            <span>Page {{ i + 1 }}</span>
            <UButton v-if="pages.length > 1" size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="`Take page ${i + 1} off`" @click="pages.splice(i, 1)" />
          </legend>
          <UFormField label="Address" :name="`url-${i}`" :error="urlProblem(p)"><UInput v-model="p.url" type="url" inputmode="url" class="w-full" placeholder="https://" autocomplete="off" /></UFormField>
          <UFormField label="Its words" :name="`text-${i}`" :error="textProblem(p)"><UTextarea v-model="p.text" class="w-full" :rows="6" /></UFormField>
        </fieldset>
        <UButton v-if="pages.length < SALES_PAGES.most" size="sm" color="neutral" variant="outline" icon="i-lucide-plus" label="Another page" @click="pages.push(blank())" />
        <p class="text-sm text-muted">Phone numbers and emails are taken out before the AI reads them. The pages themselves aren't kept, only the facts with their links.</p>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" @click="open = false" />
        <UButton type="submit" form="sales-pages" label="Read them" :loading="busy" :disabled="!ready" />
      </div>
    </template>
  </UModal>
</template>
