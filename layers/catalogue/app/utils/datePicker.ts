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
