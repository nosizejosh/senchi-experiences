import type { Hyperdrive } from '@cloudflare/workers-types'
import Redis from 'ioredis'
import pg from 'pg'
import { Resend } from 'resend'
import { trace } from '../../layers/activity/server/utils/trace'
import { heldRecipients, messagePolicy, outboxLine, subjectRef } from './outbox'
import { runtimeConfig, isNodeServer } from './runtimeConfig'

/**
 * In-memory cache fallback for development environments.
 */
const memoryCache = new Map<string, { value: string, expires?: number }>()
const memGet = (key: string) => {
  const entry = memoryCache.get(key)
  if (!entry)
    return null
  if (entry.expires && Date.now() > entry.expires) {
    memoryCache.delete(key)
    return null
  }
  return entry.value
}
const memSet = (key: string, value: string, ttl?: number) => {
  memoryCache.set(key, { value, expires: ttl ? Date.now() + ttl * 1000 : undefined })
}
const memDel = (key: string) => memoryCache.delete(key)

const getDatabaseUrl = () => {
  // @ts-expect-error globalThis.__env__ is not defined
  const hyperdrive = (process.env.HYPERDRIVE || globalThis.__env__?.HYPERDRIVE || globalThis.HYPERDRIVE) as Hyperdrive | undefined
  if (isNodeServer()) {
    return runtimeConfig.databaseUrl
  } else {
    return hyperdrive?.connectionString || runtimeConfig.databaseUrl
  }
}

/**
 * Supabase's session pooler gives this app only a small number of
 * server connections (shared with pg-boss and any local tools). The starter's
 * max of 90 made bursts queue inside Supavisor for ~16 s and then crash the
 * process. Keep the pool small, fail fast instead of hanging, and never let a
 * dropped idle connection kill the server. See docs/decisions.md D19.
 */
const createPgPool = () => {
  const pool = new pg.Pool({
    connectionString: getDatabaseUrl(),
    max: Number(process.env.NUXT_DB_POOL_MAX) || 5,
    // Longer than a minute: the every-minute jobs reopened these each time, and a new TLS connection
    // costs about 4 KB, 25 MB a day (#1241, D465)
    idleTimeoutMillis: 90000,
    connectionTimeoutMillis: 10000
  })
  pool.on('error', (err) => {
    console.error('[db] Idle client error (connection dropped, will reconnect):', err.message)
  })
  return pool
}

let pgPool: pg.Pool

export const getPgPool = () => {
  if (isNodeServer()) {
    if (!pgPool) {
      pgPool = createPgPool()
    }
    return pgPool
  } else {
    return createPgPool()
  }
}

/**
 * Cache Client with graceful fallback chain.
 * Fallback: Redis -> hubKV -> In-memory
 */
let redisClient: Redis | undefined
let redisClientErrorCount = 0
let redisDisabled = false

const getRedisClient = () => {
  if (redisDisabled) {
    return undefined
  }
  if (redisClient) {
    return redisClient
  }
  if (isNodeServer() && runtimeConfig.redisUrl) {
    redisClient = new Redis(runtimeConfig.redisUrl)
    redisClient.on('error', (err) => {
      if (err.message?.includes('ECONNREFUSED')) {
        console.warn('[Redis] Connection refused, disabling Redis and using fallback')
        redisDisabled = true
        redisClient?.disconnect()
        redisClient = undefined
      }
    })
    return redisClient
  }
  return undefined
}

export const cacheClient = {
  get: async (key: string) => {
    const client = getRedisClient()
    if (client) {
      try {
        const value = await client.get(key)
        return value
      } catch (error) {
        redisClientErrorCount += 1
        console.warn('[cacheClient] Redis GET failed, falling back', { key, error, redisClientErrorCount })
        await trace({
          action: 'redis_get_failed',
          subject: { type: 'cache_key', id: key },
          outcome: 'failure',
          words: { error: error instanceof Error ? error.message : String(error) }
        })
      }
    }

    if (typeof hubKV !== 'undefined') {
      const value = await hubKV().get(key)
      return value ? JSON.stringify(value) : null
    }
    return memGet(key)
  },
  set: async (key: string, value: string, ttl: number | undefined) => {
    const client = getRedisClient()
    const stringValue = typeof value === 'string' ? value : JSON.stringify(value)
    if (client) {
      try {
        if (ttl) {
          await client.set(key, stringValue, 'EX', ttl)
        } else {
          await client.set(key, stringValue)
        }
        return
      } catch (error) {
        redisClientErrorCount += 1
        console.warn('[cacheClient] Redis SET failed, falling back', { key, ttl, error, redisClientErrorCount })
        await trace({
          action: 'redis_set_failed',
          subject: { type: 'cache_key', id: key },
          outcome: 'failure',
          words: { error: error instanceof Error ? error.message : String(error) }
        })
      }
    }

    if (typeof hubKV !== 'undefined') {
      if (ttl) {
        await hubKV().set(key, stringValue, { ttl })
      } else {
        await hubKV().set(key, stringValue)
      }
    } else {
      memSet(key, stringValue, ttl)
    }
  },
  delete: async (key: string) => {
    const client = getRedisClient()
    if (client) {
      try {
        await client.del(key)
        return
      } catch (error) {
        redisClientErrorCount += 1
        console.warn('[cacheClient] Redis DEL failed, falling back', { key, error, redisClientErrorCount })
        await trace({
          action: 'redis_del_failed',
          subject: { type: 'cache_key', id: key },
          outcome: 'failure',
          words: { error: error instanceof Error ? error.message : String(error) }
        })
      }
    }

    if (typeof hubKV !== 'undefined') {
      await hubKV().del(key)
    } else {
      memDel(key)
    }
  }
}

/**
 * Email client. Created on first use, and only when NUXT_RESEND_API_KEY is set,
 * so the server starts without email configured (email receipts arrive in
 * slice 3). Without a key, send() returns an error result instead of throwing,
 * which every caller already handles via `response.error`.
 *
 * The only way the server sends email (D88): unless NUXT_MESSAGES_LIVE=true,
 * a message to anyone not on the allowlist is held in the outbox (a log line,
 * no address) and reported as sent, so flows carry on as they would.
 */
let _resend: Resend | undefined
let warnedHeld = false
export const resendInstance = {
  emails: {
    send: async (...args: Parameters<Resend['emails']['send']>): ReturnType<Resend['emails']['send']> => {
      const [msg] = args as unknown as [{ to?: string | string[], cc?: string | string[], bcc?: string | string[], subject?: string }]
      const held = heldRecipients(messagePolicy(), msg?.to, msg?.cc, msg?.bcc)
      if (held.length) {
        // Live email forgotten at go-live would look like this on every message (D88)
        if (!warnedHeld && runtimeConfig.resendApiKey && process.env.NODE_ENV === 'production') {
          warnedHeld = true
          console.warn('[outbox] Email is configured but NUXT_MESSAGES_LIVE is off: only the super-admins and NUXT_MESSAGES_ALLOWLIST get mail. Set it to true where real guests are served.')
        }
        // Never the subject, only the booking codes in it: features write it, and it can name a guest ("Your gift card for Esi", #612)
        const ref = subjectRef(msg?.subject)
        console.log(outboxLine('email', held) + (ref ? ` ref=${ref}` : ''))
        return { data: { id: 'outbox' }, error: null } as unknown as Awaited<ReturnType<Resend['emails']['send']>>
      }
      if (!runtimeConfig.resendApiKey) {
        console.warn('[email] NUXT_RESEND_API_KEY not set: email not sent')
        return { data: null, error: { name: 'missing_api_key', message: 'Email is not configured (NUXT_RESEND_API_KEY not set)' } } as unknown as Awaited<ReturnType<Resend['emails']['send']>>
      }
      _resend ??= new Resend(runtimeConfig.resendApiKey)
      return _resend.emails.send(...args)
    }
  }
}
