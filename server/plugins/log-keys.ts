import { format } from 'node:util'
import { maskRequestError } from '../utils/keyedPaths'

/**
 * A request that fails is logged by Nitro's own error handler with its whole
 * address, so a keyed link or a signed `?token=` would be in the log (#1383).
 * It offers no hook for that line, so what goes to console.error is masked
 * here. Every other line is written as it was.
 */
export default defineNitroPlugin(() => {
  const write = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].startsWith('[request error]')) write('%s', maskRequestError(format(...args)))
    else write(...args)
  }
})
