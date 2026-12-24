/** The button is what counts a tap (#320, D293): the check on the route adds `tap=1` itself, so this holds the button to it */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('Plan it with your group asks for the link with tap: 1, and nothing else does', () => {
  const button = readFileSync('layers/booking/app/components/PlanWithGroup.vue', 'utf8')
  expect(button).toMatch(/\/trip`, \{ query: \{ token: props\.token, tap: 1 \} \}/)
  expect(readFileSync('layers/booking/app/pages/booking/[code].vue', 'utf8')).not.toMatch(/tap: 1/)
})
