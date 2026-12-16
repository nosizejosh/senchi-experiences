/**
 * Open the calendar for a date field (#171, #257, #297). On phones a tap
 * on the field already does this, but on laptops only the small calendar
 * icon does, and a field that has just appeared needs a second tap. Must
 * be called from a tap or click (browsers refuse it otherwise); where it's
 * refused or unsupported the field gets focus instead. On a laptop (a mouse
 * and hover) it opens the designed calendar instead, loaded only now.
 */
export function openDatePicker(el: EventTarget | HTMLInputElement | null | undefined, event?: Event) {
  if (!(el instanceof HTMLInputElement)) return
  // Laptops get the designed calendar (#297, D186); phones keep their own picker
  if (onLaptop()) {
    // The browser's own calendar must not open as well
    event?.preventDefault()
    import('../calendar/laptopCalendar').then(
      m => {
        try { m.openLaptopCalendar(el) }
        catch (e) { console.error('laptop calendar', e) }
      },
      // The chunk didn't load (offline): the browser's own calendar is still there
      () => { if (el.isConnected) nativePicker(el) }
    )
    return
  }
  nativePicker(el)
}

/** A mouse and a hover: a laptop or desktop. Phones and tablets (touch) keep the browser's own picker */
function onLaptop(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches
}

function nativePicker(el: HTMLInputElement) {
  try {
    el.showPicker()
  }
  catch {
    el.focus()
  }
}

/**
 * Open the calendar for a field that has only just appeared (Pick a date,
 * #292). Chrome places its calendar from where the field was last painted;
 * called in the same frame the field was added, that is nowhere, and the
 * calendar opens in the window's top-left corner on laptops. Waiting two
 * frames lets the field be painted first; the tap still counts (browsers
 * allow a few seconds).
 */
export function openDatePickerWhenShown(getEl: () => HTMLInputElement | null | undefined) {
  requestAnimationFrame(() => requestAnimationFrame(() => openDatePicker(getEl())))
}
