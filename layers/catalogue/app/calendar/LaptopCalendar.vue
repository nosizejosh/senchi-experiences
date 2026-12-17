<script setup lang="ts">
/**
 * The laptop calendar (#297, D186): reka-ui's unstyled Calendar, drawn with the
 * design system, under the date field. It is only ever loaded by
 * `openLaptopCalendar()` when a guest taps a date field on a laptop, in its own
 * chunk, so no guest page pays for reka-ui or the date library (D52, D53).
 * Plain CSS and no Nuxt UI: guest pages have no Nuxt UI stylesheet.
 */
import { CalendarCell, CalendarCellTrigger, CalendarGrid, CalendarGridBody, CalendarGridHead, CalendarGridRow, CalendarHeadCell, CalendarHeader, CalendarHeading, CalendarNext, CalendarPrev, CalendarRoot } from 'reka-ui'
import { parseDate } from '@internationalized/date'
import type { CalendarDate, DateValue } from '@internationalized/date'
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{
  /** The field's date, YYYY-MM-DD, or '' */
  value: string
  min?: string
  max?: string
  /** Where the field is, in the page's own coordinates (the calendar sits under it) */
  left: number
  top: number
  /** The field's name for a screen reader */
  label: string
  /** The date field: a press on it is not "outside" (the next tap on it closes the calendar, in laptopCalendar.ts) */
  anchor: HTMLElement
}>()
/** `close(false)`: a press elsewhere, so focus stays where the guest put it */
const emit = defineEmits<{ pick: [iso: string], close: [returnFocus?: boolean] }>()

const parse = (iso?: string): CalendarDate | undefined => {
  try { return iso ? parseDate(iso) : undefined }
  catch { return undefined }
}
const minValue = parse(props.min)
const maxValue = parse(props.max)
// A typed day outside the allowed range isn't selected: the calendar opens on the month it can pick from
const inRange = (d?: CalendarDate) => !!d && (!minValue || d.compare(minValue) >= 0) && (!maxValue || d.compare(maxValue) <= 0)
const asked = parse(props.value)
const selected = ref<DateValue | undefined>(inRange(asked) ? asked : undefined)
const placeholder = ref<DateValue | undefined>(!inRange(asked) && minValue ? minValue : undefined)
const root = ref<HTMLElement | null>(null)
// "Choose the date: Arriving on", not "Choose the date: Choose the date"
const name = /^choose the date/i.test(props.label) ? props.label : `Choose the date: ${props.label}`

function choose(d: DateValue | undefined) {
  if (d) emit('pick', d.toString())
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); emit('close') }
}
// A press anywhere else closes it; a press in the field itself (the one that opened it) doesn't reopen it
function onOutside(e: Event) {
  const t = e.target as Node
  if (root.value && !root.value.contains(t) && !props.anchor.contains(t)) emit('close', false)
}
// Tabbing out of the calendar closes it and puts focus back on the field
function onFocusOut(e: FocusEvent) {
  const to = e.relatedTarget as Node | null
  if (to && root.value && !root.value.contains(to) && !props.anchor.contains(to)) emit('close', false)
}
const onAway = () => emit('close', false)

onMounted(async () => {
  document.addEventListener('keydown', onKey, true)
  document.addEventListener('pointerdown', onOutside, true)
  // The calendar sits at page coordinates: moving the page or the window closes it
  window.addEventListener('resize', onAway)
  window.addEventListener('scroll', onAway, { capture: true, passive: true })
  window.addEventListener('pagehide', onAway)
  await nextTick()
  // Keyboard users land on the chosen day (or today, or the first day that can be picked)
  root.value?.querySelector<HTMLElement>('[data-selected], [data-today]:not([data-disabled]), [role="gridcell"]:not([data-disabled]) [role="button"]')?.focus()
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey, true)
  document.removeEventListener('pointerdown', onOutside, true)
  window.removeEventListener('resize', onAway)
  window.removeEventListener('scroll', onAway, { capture: true })
  window.removeEventListener('pagehide', onAway)
})
</script>

<template>
  <div ref="root" class="lc" role="dialog" :aria-label="name" :style="{ left: `${left}px`, top: `${top}px` }" @focusout="onFocusOut">
    <CalendarRoot v-slot="{ weekDays, grid }" :model-value="selected" :placeholder="placeholder" :min-value="minValue" :max-value="maxValue" locale="en-GH" :week-starts-on="1" weekday-format="short" fixed-weeks prevent-deselect @update:model-value="choose">
      <CalendarHeader class="lc-head">
        <CalendarPrev class="lc-nav" aria-label="Earlier month"><span aria-hidden="true">‹</span></CalendarPrev>
        <CalendarHeading class="lc-title" />
        <CalendarNext class="lc-nav" aria-label="Later month"><span aria-hidden="true">›</span></CalendarNext>
      </CalendarHeader>
      <CalendarGrid v-for="month in grid" :key="month.value.toString()" class="lc-grid">
        <CalendarGridHead>
          <CalendarGridRow class="lc-row">
            <CalendarHeadCell v-for="day in weekDays" :key="day" class="lc-wd">{{ day }}</CalendarHeadCell>
          </CalendarGridRow>
        </CalendarGridHead>
        <CalendarGridBody>
          <CalendarGridRow v-for="(week, i) in month.rows" :key="`w${i}`" class="lc-row">
            <CalendarCell v-for="d in week" :key="d.toString()" :date="d" class="lc-cell">
              <CalendarCellTrigger :day="d" :month="month.value" class="lc-day" />
            </CalendarCell>
          </CalendarGridRow>
        </CalendarGridBody>
      </CalendarGrid>
    </CalendarRoot>
  </div>
</template>

<style>
.lc { position: absolute; z-index: 60; width: 19rem; padding: .75rem; border: 1px solid var(--ds-line, #ebebeb); border-radius: 18px; background: var(--ds-surface-raised, #fff); color: var(--ds-ink, #222); box-shadow: 0 8px 28px rgba(0, 0, 0, .16); font-size: .9375rem; }
.lc-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: .5rem; }
.lc-title { font-weight: 800; }
.lc-nav { width: 2.5rem; height: 2.5rem; border: 0; border-radius: 12px; background: transparent; color: inherit; font-size: 1.5rem; line-height: 1; cursor: pointer; }
.lc-nav:hover { background: var(--ds-surface-muted, #f7f7f7); }
.lc-nav[data-disabled] { opacity: .35; cursor: default; }
.lc-grid { width: 100%; border-collapse: collapse; }
.lc-row { display: grid; grid-template-columns: repeat(7, 1fr); }
.lc-wd { padding: .25rem 0; text-align: center; font-size: .8125rem; font-weight: 600; color: var(--ds-ink-muted, #6a6a6a); }
.lc-cell { text-align: center; }
.lc-day { display: inline-flex; align-items: center; justify-content: center; width: 2.5rem; height: 2.5rem; border-radius: 12px; cursor: pointer; font-weight: 600; }
.lc-day:hover { background: var(--ds-surface-muted, #f7f7f7); }
.lc-day[data-outside-view] { color: var(--ds-ink-muted, #6a6a6a); font-weight: 400; }
.lc-day[data-today] { box-shadow: inset 0 0 0 2px var(--ds-line-strong, #8c8c8c); }
.lc-day[data-selected] { background: var(--ds-primary, #c8481a); color: #fff; box-shadow: none; }
.lc-day[data-disabled], .lc-day[data-unavailable] { color: var(--ds-ink-muted, #6a6a6a); opacity: .45; text-decoration: line-through; cursor: default; pointer-events: none; }
.lc-day:focus-visible, .lc-nav:focus-visible { outline: 2px solid var(--ds-focus, #222); outline-offset: 2px; }
</style>
