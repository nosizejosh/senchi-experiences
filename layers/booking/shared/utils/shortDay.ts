/**
 * "Sat 18 Jan", in Ghana (GMT all year), for partners' pages, messages and a
 * hunt's words. In a file of its own, as it is drawn on guest pages too: from
 * the partner portal's it brought the receipt and the tax settings along (#1445).
 */
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function shortDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`)
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}
