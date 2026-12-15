import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

/**
 * Pages are sent compressed when the browser accepts it (#115): brotli at a
 * fast level, else gzip. A page of about 90 KB becomes about 15 KB, which is
 * most of the first paint on a phone. Build files are precompressed instead
 * (nitro.compressPublicAssets). API replies are left alone.
 *
 * Error pages are not compressed here (#396). Nuxt's error handler renders
 * them through an inner request to /__nuxt_error, reads that reply as text
 * and sends it on with the inner reply's headers; compressed bytes read as
 * text can't be decoded, so browsers showed their own error screen. The
 * error page therefore leaves the server uncompressed (the CDN compresses
 * it on the way to the guest).
 */
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:response', (response, { event }) => {
    if (event.path.startsWith('/__nuxt_error')) return
    const type = String(response.headers?.['content-type'] ?? '')
    if (!type.includes('text/html') || typeof response.body !== 'string' || response.body.length < 1024) return
    if (response.headers?.['content-encoding']) return
    const accepts = String(getRequestHeader(event, 'accept-encoding') ?? '')
    const enc = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null
    if (!enc) return
    const body = enc === 'br'
      ? brotliCompressSync(response.body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_SIZE_HINT]: response.body.length } })
      : gzipSync(response.body, { level: 6 })
    response.body = body as unknown as string
    response.headers = { ...response.headers, 'content-encoding': enc, vary: 'Accept-Encoding' }
    delete (response.headers as Record<string, unknown>)['content-length']
  })
})
