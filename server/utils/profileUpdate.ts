import { APIError } from 'better-auth/api'
import { plainNameProblem } from './plainText'

/**
 * What a person may change about themselves through `/update-user` (#472,
 * D175): the name, 2 to 80 characters once trimmed (trimmed in place). A
 * photo waits for an upload that checks the image (#501), so `image` is
 * refused: any address set here would load in teammates' browsers.
 */
export function checkProfileUpdate(body: Record<string, unknown> | undefined): void {
  if (!body) return
  if ('image' in body) throw new APIError('BAD_REQUEST', { message: 'A photo can\'t be set here yet.' })
  if ('name' in body) {
    const problem = plainNameProblem(body.name, 'A name', 2, 80)
    if (problem) throw new APIError('BAD_REQUEST', { message: problem })
    body.name = String(body.name).trim()
  }
}
