/**
 * Ghana's day is UTC's. A check that sets something up for "today" and then
 * has the server read it fails when midnight falls between the two: the
 * server is on the next day and the check isn't (#1051, #1053). So with too
 * little of the day left, it waits for the new one before setting anything
 * up. `minutes`: comfortably more than the part that needs one day takes.
 */
export async function sameDayFor(minutes) {
  const left = 86_400_000 - Date.now() % 86_400_000
  if (left > minutes * 60_000) return
  console.log(`     ${Math.ceil(left / 1000)} s of the day left: waiting for the new one`)
  await new Promise(r => setTimeout(r, left + 1_000))
}
