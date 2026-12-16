/**
 * What a failed `$fetch` or Better-Auth call throws, as far as the pages read
 * it (#262). `catch (e)` is `unknown`; `asApiError(e)` gives the fields the
 * pages show in toasts, without `any`.
 */
export interface ApiError {
  message?: string
  statusMessage?: string
  statusCode?: number
  code?: string
  /** Set by ofetch when the server answered; absent when no answer came (no signal) */
  response?: unknown
  data?: { message?: string, statusMessage?: string, code?: string, data?: { blockers?: string[] } & Record<string, unknown> }
}

export function asApiError(e: unknown): ApiError {
  return (e && typeof e === 'object' ? e : {}) as ApiError
}
