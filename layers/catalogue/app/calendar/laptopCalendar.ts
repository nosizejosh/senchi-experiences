/**
 * Opens the designed calendar under a date field (#297, D186). This file and
 * LaptopCalendar.vue are imported only from `openDatePicker()` (utils/datePicker.ts)
 * through a dynamic import, so reka-ui and the date library load when a guest on
 * a laptop taps a date field, never with a page. It mounts the calendar in its
 * own small Vue app on the page's <body>, so it needs nothing from the page
 * around it and goes away when it closes.
 */
import { createApp, h } from 'vue'
import LaptopCalendar from './LaptopCalendar.vue'

let open: { close: (returnFocus?: boolean) => void, input: HTMLInputElement, app: object } | null = null

export function openLaptopCalendar(input: HTMLInputElement) {
  // The field may have gone while the chunk loaded (a chip removed it)
  if (!input.isConnected) return
  // A second tap on the field that has it open closes it
  if (open) {
    const same = open.input === input
    open.close()
    if (same) return
  }
  const host = document.createElement('div')
  document.body.appendChild(host)
  const r = input.getBoundingClientRect()
  const width = 19 * 16 + 24 + 2
  const left = Math.max(8, Math.min(r.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - width - 8))
  // Under the field; above it when there is no room below
  const below = r.bottom + 6
  const room = window.innerHeight - r.bottom
  const top = (room < 380 && r.top > room ? Math.max(8, r.top - 6 - 372) : below) + window.scrollY
  const label = (input.getAttribute('aria-label') ?? input.labels?.[0]?.textContent ?? 'date').replace(/\s+/g, ' ').trim()
  const app = createApp({
    render: () => h(LaptopCalendar, {
      value: input.value,
      min: input.min,
      max: input.max,
      left,
      top,
      label,
      anchor: input,
      onPick: (iso: string) => {
        input.value = iso
        // v-model on a date field listens for input; change for anything else that does
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.dispatchEvent(new Event('change', { bubbles: true }))
        close()
      },
      onClose: (returnFocus = true) => close(returnFocus)
    })
  })
  function close(returnFocus = true) {
    // Only this calendar's own close counts: an older one must not shut a newer one
    if (!open || open.app !== app) return
    open = null
    app.unmount()
    host.remove()
    if (returnFocus && input.isConnected) input.focus({ preventScroll: true })
  }
  open = { close, input, app }
  app.mount(host)
}
