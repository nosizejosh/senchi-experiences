<script setup lang="ts">
/**
 * "Save to a list" (#229, D51): tick the lists this item belongs in, or
 * start a new one by typing its name. Opened from the heart's Change list
 * and from a page's Save button. Changes apply as they're tapped.
 */
const sheet = useSaveSheet()
const saved = useSaved()
const dlg = ref<HTMLDialogElement | null>(null)
const newName = ref('')
const nameInput = ref<HTMLInputElement | null>(null)
const opener = ref<HTMLElement | null>(null)

watch(() => sheet.item.value, (it) => {
  if (it) {
    opener.value = document.activeElement as HTMLElement | null
    newName.value = ''
    nextTick(() => dlg.value?.open || dlg.value?.showModal())
  }
  else if (dlg.value?.open) dlg.value.close()
})
// The sheet loads only when a heart asks for it (#239, #259), so it opens as soon as its dialog is in the page
onMounted(() => {
  if (!sheet.item.value) return
  opener.value = document.activeElement as HTMLElement | null
  newName.value = ''
  if (!dlg.value?.open) dlg.value?.showModal()
})
function onClose() {
  sheet.close()
  opener.value?.focus?.()
}
const inList = (id: string) => !!sheet.item.value && saved.listsWith(sheet.item.value.kind, sheet.item.value.slug).includes(id)
function toggle(id: string) {
  const it = sheet.item.value
  if (!it) return
  if (inList(id)) saved.unsave(it.kind, it.slug, id)
  else saved.save(it.kind, it.slug, id)
}
const full = computed(() => saved.state.value.lists.length >= MAX_LISTS)
function create() {
  const it = sheet.item.value
  const id = saved.createList(newName.value)
  if (id && it) saved.save(it.kind, it.slug, id)
  newName.value = ''
  nameInput.value?.focus()
}
</script>

<template>
  <dialog ref="dlg" class="save-sheet" aria-labelledby="save-sheet-h" @close="onClose" @click.self="dlg?.close()">
    <div v-if="sheet.item.value" class="p-5">
      <h2 id="save-sheet-h" class="font-heading text-lg font-extrabold text-ds-ink">Save to a list</h2>
      <p class="mt-0.5 text-sm text-ds-ink-muted">{{ sheet.item.value.name }}</p>
      <ul class="mt-3 space-y-1.5">
        <li v-for="l in saved.state.value.lists" :key="l.id">
          <button type="button" class="list-row" :aria-pressed="inList(l.id)" @click="toggle(l.id)">
            <span class="tick" aria-hidden="true">{{ inList(l.id) ? '✓' : '' }}</span>
            <span class="min-w-0 flex-1 truncate text-left font-semibold">{{ l.name }}</span>
            <span class="text-[0.8125rem] text-ds-ink-muted">{{ l.items.length }}</span>
          </button>
        </li>
      </ul>
      <form class="mt-3 flex gap-2" @submit.prevent="create">
        <label class="sr-only" for="new-list">New list name</label>
        <input id="new-list" ref="nameInput" v-model="newName" :disabled="full" maxlength="40" class="new-list" :placeholder="full ? 'You have 20 lists, the most I keep' : 'New list, e.g. Mum\'s 60th'" autocomplete="off">
        <button type="submit" class="mk-btn" :disabled="full || !newName.trim()">Create</button>
      </form>
      <button type="button" class="mt-4 w-full text-sm font-semibold text-ds-ink-muted underline" @click="dlg?.close()">Done</button>
    </div>
  </dialog>
</template>

<style scoped>
.save-sheet { width: 100%; max-width: 26rem; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; }
@media (min-width: 640px) { .save-sheet { margin: auto; border-radius: 24px; } }
.save-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.list-row { display: flex; align-items: center; gap: 0.75rem; width: 100%; min-height: 48px; padding: 0 0.75rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-m); color: var(--ds-ink); }
.list-row[aria-pressed="true"] { border-color: var(--ds-ink); }
.tick { display: grid; place-items: center; width: 1.5rem; height: 1.5rem; border: 1.5px solid var(--ds-line-strong); border-radius: 6px; font-weight: 800; font-size: 0.8125rem; }
.list-row[aria-pressed="true"] .tick { background: var(--ds-ink); border-color: var(--ds-ink); color: #fff; }
.new-list { flex: 1; min-width: 0; min-height: 44px; padding: 0 0.75rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-m); color: var(--ds-ink); }
.new-list:focus-visible, .list-row:focus-visible, .mk-btn:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.mk-btn { min-height: 44px; padding: 0 1rem; border-radius: var(--ds-radius-m); background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.mk-btn:disabled { opacity: 0.45; }
</style>
