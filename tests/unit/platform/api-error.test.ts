import { describe, expect, it } from 'vitest'
import { asApiError } from '../../../layers/shared/app/utils/apiError'

describe('asApiError (#262)', () => {
  it('reads what a failed $fetch carries', () => {
    expect(asApiError({ data: { message: 'No' }, statusMessage: 'Bad' }).data?.message).toBe('No')
  })
  it('never throws on what is not an object, as the old catch (e: any) did on null', () => {
    for (const v of [null, undefined, 'text', 42]) expect(asApiError(v).data?.message).toBeUndefined()
  })
})
