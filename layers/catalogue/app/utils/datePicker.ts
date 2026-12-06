/**
 * Open the browser's calendar for a date field (#171, #257). On phones a tap
 * on the field already does this, but on laptops only the small calendar
 * icon does, and a field that has just appeared needs a second tap. Must
 * be called from a tap or click (browsers refuse it otherwise); where it's
 * refused or unsupported the field gets focus instead.
 */
export function openDatePicker(el: EventTarget | HTMLInputElement | null | undefined) {
  if (!(el instanceof HTMLInputElement)) return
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
