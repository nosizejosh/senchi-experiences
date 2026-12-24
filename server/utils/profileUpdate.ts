import { APIError } from 'better-auth/api'
import { plainNameProblem } from './plainText'

/**
 * What a person may change about themselves through `/update-user` (#472,
 * D175): the name, 2 to 80 characters once trimmed (trimmed in place).
 * `image` is refused: any address set here would load in teammates'
 * browsers. A photo goes through POST /api/profile/photo, which draws it
 * again and writes the address itself (#501, D296).
 */
export function checkProfileUpdate(body: Record<string, unknown> | undefined): void {
  if (!body) return
  if ('image' in body) throw new APIError('BAD_REQUEST', { message: 'A photo is set in Settings → Profile, not here.' })
  if ('name' in body) {
    const problem = plainNameProblem(body.name, 'A name', 2, 80)
    if (problem) throw new APIError('BAD_REQUEST', { message: problem })
    body.name = String(body.name).trim()
  }
}
