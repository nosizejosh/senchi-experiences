<script setup lang="ts">
/**
 * In-stay ordering (#66, D284): each flat's QR card (on or off, its short
 * name, print it, a new code), and which published things are on the menu
 * guests order from. The host's owners and admins; the server refuses
 * everyone else. docs/manual/33-in-stay-ordering.md
 */
import { renderSVG } from 'uqr'
import { fetchProblem } from '../../../../shared/utils/staff'

interface Flat { product: string, name: string, unit: { id: string, label: string, code: string, active: boolean, codeChangedAt: string } | null }
interface Thing { product: string, name: string, kind: string, by: string | null, guestPricePesewas: number | null, priceBasis: string, noticeHours: number, inStay: 'no' | 'also' | 'only', problem: string | null }
interface Setup { flats: Flat[], menu: Thing[] }

const route = useRoute()
const slug = computed(() => String(route.params.tenant_slug))
const toast = useToast()
const { profile } = useOrgProfile()
const { data, error } = await useFetch<Setup>(() => `/api/host/${slug.value}/in-stay/setup`)
const busy = ref<string | null>(null)
const names = reactive<Record<string, string>>({})
/** "F2, a flat for two" → F2; whole words only, up to the card's 12 letters */
const shortName = (n: string) => n.split(',')[0]!.split(' ').reduce((s, w) => `${s} ${w}`.trim().length <= 12 ? `${s} ${w}`.trim() : s, '') || n.slice(0, 12)
const nameOf = (f: Flat) => names[f.product] ?? f.unit?.label ?? shortName(f.name)

async function save(key: string, path: string, method: 'PUT' | 'POST', body: Record<string, unknown>, said: string) {
  busy.value = key
  try {
    data.value = await $fetch<Setup>(`/api/host/${slug.value}/in-stay/${path}`, { method, body })
    toast.add({ title: said, color: 'success' })
  }
  catch (e) {
    toast.add({ title: 'Not saved', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = null
  }
}
const setUnit = (f: Flat, active: boolean) => save(f.product, `units/${f.product}`, 'PUT', { active, label: nameOf(f) }, active ? `${nameOf(f)}'s card is on` : `${nameOf(f)}'s card is off`)
const renewing = ref<Flat | null>(null)
async function renew() {
  const f = renewing.value!
  await save(f.product, `units/${f.product}/code`, 'POST', {}, `${f.unit!.label} has a new code. Print its card again`)
  renewing.value = null
}
const CHOICES = [{ label: 'Not on the menu', value: 'no' }, { label: 'On the menu and the site', value: 'also' }, { label: 'Only on the menu', value: 'only' }]
const price = (t: Thing) => t.guestPricePesewas == null ? '' : `${formatCedis(t.guestPricePesewas)} ${t.priceBasis === 'per_person' ? 'a person' : t.priceBasis === 'car' ? 'a car' : ''}`

const address = (f: Flat) => `${window.location.origin}/in/${f.unit!.code}`
const text = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
/** The A6 card in a window of its own, so the printer gets the card and nothing else */
function print(f: Flat) {
  const w = window.open('', '_blank', 'width=460,height=640')
  if (!w) return toast.add({ title: 'Allow pop-ups for this site to print the card', color: 'warning' })
  const spaced = f.unit!.code.replace(/(.{4})(?=.)/g, '$1 ')
  w.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${text(f.unit!.label)} card</title><style>@page{size:A6;margin:0}*{box-sizing:border-box;margin:0}body{width:105mm;height:148mm;padding:10mm 9mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;font-family:"Plus Jakarta Sans",system-ui,sans-serif;color:#222}h1{font-size:21pt;line-height:1.12;letter-spacing:-.3pt}.q{width:52mm;height:52mm}.q svg{width:100%;height:100%}.s{font-size:11pt;line-height:1.4}.t{font-size:8.5pt;line-height:1.4}</style></head><body><p class="s"><b>${text(profile.value?.name ?? '')} · ${text(f.unit!.label)}</b></p><h1>Hungry? Celebrating? Heading out?</h1><div class="q">${renderSVG(address(f), { border: 1 })}</div><p class="s">Point your camera here to order and pay from your phone. Have your booking code ready.</p><p class="t">No camera? Type ${text(window.location.host)}/in/ and then<br><b>${spaced}</b> with no spaces</p></body></html>`)
  w.document.close()
  w.focus()
  setTimeout(() => w.print(), 300)
}
</script>

<template>
  <UDashboardPanel id="in-stay">
    <template #header>
      <UDashboardNavbar title="In-stay ordering">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton :to="`/host/${slug}`" external color="neutral" variant="outline" icon="i-lucide-smartphone" label="Host app" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="error.statusCode === 403 ? 'Owners and admins set this up' : 'Could not load in-stay ordering'" :description="error.statusCode === 403 ? 'You can still see and tap orders in the host app.' : error.statusMessage || error.message" />
      <div v-else-if="data" class="grid items-start gap-4 xl:grid-cols-2">
        <UCard>
          <template #header>
            <h2 class="font-semibold text-highlighted">Flats and their QR cards</h2>
            <p class="mt-1 text-sm text-muted">Each flat has its own code. Only a guest staying there that day can order with it. A new code stops the printed card at once.</p>
          </template>
          <p v-if="!data.flats.length" class="text-sm text-muted">No stays of your own in the catalogue yet.</p>
          <ul class="divide-y divide-default">
            <li v-for="f in data.flats" :key="f.product" class="py-3 first:pt-0 last:pb-0">
              <div class="flex flex-wrap items-end justify-between gap-3">
                <div class="min-w-0">
                  <p class="font-medium text-highlighted">{{ f.name }}</p>
                  <UFormField label="Name on the card" size="sm" class="mt-1 w-40">
                    <UInput :model-value="nameOf(f)" maxlength="12" @update:model-value="names[f.product] = String($event)" />
                  </UFormField>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <UButton v-if="f.unit && names[f.product] && names[f.product] !== f.unit.label" size="sm" label="Save name" :loading="busy === f.product" @click="setUnit(f, f.unit.active)" />
                  <template v-if="f.unit?.active">
                    <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-printer" label="Print card" :aria-label="`Print card for ${f.unit.label}`" @click="print(f)" />
                    <UButton size="sm" color="neutral" variant="outline" label="New code" :aria-label="`New code for ${f.unit.label}`" @click="renewing = f" />
                    <UButton size="sm" color="neutral" variant="ghost" label="Turn off" :aria-label="`Turn off ${f.unit.label}'s card`" :loading="busy === f.product" @click="setUnit(f, false)" />
                  </template>
                  <UButton v-else size="sm" label="Turn on" :aria-label="`Turn on the card for ${f.name}`" :loading="busy === f.product" @click="setUnit(f, true)" />
                </div>
              </div>
              <p v-if="f.unit?.active" class="mt-2 break-all text-xs text-muted">/in/{{ f.unit.code }}</p>
            </li>
          </ul>
        </UCard>

        <UCard>
          <template #header>
            <h2 class="font-semibold text-highlighted">On the menu</h2>
            <p class="mt-1 text-sm text-muted">Published things that sell without asking first. Prices, times and notice come from each one's page in the catalogue. "Only on the menu" takes it off the public site.</p>
          </template>
          <p v-if="!data.menu.length" class="text-sm text-muted">Nothing in the catalogue to put on the menu yet.</p>
          <ul class="divide-y divide-default">
            <li v-for="t in data.menu" :key="t.product" class="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div class="min-w-0">
                <p class="font-medium text-highlighted">{{ t.name }}<span v-if="t.by" class="font-normal text-muted">, {{ t.by }}</span></p>
                <p class="text-sm text-muted">{{ price(t) }}<template v-if="price(t)"> · </template>{{ t.noticeHours ? `ordered ${t.noticeHours} ${t.noticeHours === 1 ? 'hour' : 'hours'} ahead` : 'ordered up to the time itself' }}</p>
                <p v-if="t.problem && t.inStay !== 'no'" class="text-sm text-error">Guests don't see it now: {{ t.problem.toLowerCase() }}.{{ t.inStay === 'only' ? ' The public site doesn\'t either.' : '' }}</p>
              </div>
              <p v-if="t.problem && t.inStay === 'no'" class="text-sm text-muted">{{ t.problem }}</p>
              <USelect v-else :model-value="t.inStay" :items="CHOICES" class="w-56" :aria-label="`Where ${t.name} sells`" :disabled="busy === t.product" @update:model-value="save(t.product, `menu/${t.product}`, 'PUT', { inStay: $event }, `${t.name}: ${CHOICES.find(c => c.value === $event)!.label.toLowerCase()}`)" />
            </li>
          </ul>
        </UCard>
      </div>
      <UModal :open="!!renewing" :title="`A new code for ${renewing?.unit?.label}?`" description="The printed card, and every phone that opened the menu with it, stop working at once. Print the new card before the next guest arrives." @update:open="renewing = null">
        <template #footer>
          <UButton label="Make a new code" :loading="!!busy" @click="renew" />
          <UButton color="neutral" variant="outline" label="Keep this one" @click="renewing = null" />
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
