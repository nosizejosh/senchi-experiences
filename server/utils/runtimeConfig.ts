import type { NitroRuntimeConfig } from 'nitropack/types'
import { config } from 'dotenv'

let runtimeConfigInstance: NitroRuntimeConfig

export const generateRuntimeConfig = () => ({
  preset: process.env.NUXT_NITRO_PRESET,
  betterAuthSecret: process.env.NUXT_BETTER_AUTH_SECRET,
  // Resend
  resendApiKey: process.env.NUXT_RESEND_API_KEY,
  // Github
  githubClientId: process.env.NUXT_GH_CLIENT_ID,
  githubClientSecret: process.env.NUXT_GH_CLIENT_SECRET,
  // Google
  googleClientId: process.env.NUXT_GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.NUXT_GOOGLE_CLIENT_SECRET,
  // Paystack
  paystackSecretKey: process.env.NUXT_PAYSTACK_SECRET_KEY,
  paystackWebhookSigningSecret: process.env.NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET,
  // Partner payouts (off unless NUXT_PAYOUTS_ENABLED=true; D12)
  payoutsEnabled: process.env.NUXT_PAYOUTS_ENABLED === 'true',
  payoutGatewayDefault: process.env.NUXT_PAYOUT_GATEWAY_DEFAULT,
  payoutGatewayGh: process.env.NUXT_PAYOUT_GATEWAY_GH,
  flutterwaveSecretKey: process.env.NUXT_FLUTTERWAVE_SECRET_KEY,
  pawapayApiKey: process.env.NUXT_PAWAPAY_API_KEY,
  pawapayBaseUrl: process.env.NUXT_PAWAPAY_BASE_URL,
  // DB
  redisUrl: process.env.NUXT_REDIS_URL,
  databaseUrl: process.env.NUXT_DATABASE_URL,
  // Finding places and roads (#1270, D467): NUXT_PLACES_MAPBOX_TOKEN and so on. Empty here on purpose, so a
  // build never holds a key: Nitro reads the variable when the server starts
  places: { mapboxToken: '', googleKey: '', osmSearchUrl: '', osmRoadsUrl: '', geoapifyKey: '' },
  // File Manager
  fileManager: {
    storage: {
      provider: (process.env.NUXT_APP_STORAGE as 'local' | 's3' | 'r2') || 'local',
      local: {
        uploadDir: process.env.NUXT_LOCAL_UPLOAD_DIR || './uploads',
        publicPath: process.env.NUXT_LOCAL_PUBLIC_PATH || '/uploads'
      },
      s3: {
        region: process.env.NUXT_S3_REGION || 'us-east-1',
        accessKeyId: process.env.NUXT_S3_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.NUXT_S3_SECRET_ACCESS_KEY || '',
        bucketName: process.env.NUXT_S3_BUCKET_NAME || '',
        publicUrl: process.env.NUXT_S3_PUBLIC_URL,
        endpoint: process.env.NUXT_S3_ENDPOINT
      },
      r2: {
        accountId: process.env.NUXT_CF_ACCOUNT_ID || '',
        accessKeyId: process.env.NUXT_CF_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.NUXT_CF_SECRET_ACCESS_KEY || '',
        bucketName: process.env.NUXT_CF_R2_BUCKET_NAME || '',
        publicUrl: process.env.NUXT_CF_R2_PUBLIC_URL
      }
    },
    maxFileSize: Number(process.env.NUXT_FILE_MAX_SIZE) || 10 * 1024 * 1024, // 10MB default
    allowedMimeTypes: process.env.NUXT_FILE_ALLOWED_TYPES?.split(',') || undefined,
    uploadRateLimit: {
      maxUploadsPerWindow: Number(process.env.NUXT_FILE_RATE_LIMIT_MAX) || 100,
      windowSizeMinutes: Number(process.env.NUXT_FILE_RATE_LIMIT_WINDOW) || 1
    }
  },
  public: {
    baseURL: process.env.NUXT_APP_URL,
    /** The platform's brand (#870, D355): read through siteBrand() and useSiteBrand(), never here */
    brandName: process.env.NUXT_PUBLIC_BRAND_NAME || '',
    brandShort: process.env.NUXT_PUBLIC_BRAND_SHORT || '',
    brandUrl: process.env.NUXT_PUBLIC_BRAND_URL || '',
    brandCampaignUrl: process.env.NUXT_PUBLIC_BRAND_CAMPAIGN_URL || '',
    brandTagline: process.env.NUXT_PUBLIC_BRAND_TAGLINE || '',
    brandTaglineQuiet: process.env.NUXT_PUBLIC_BRAND_TAGLINE_QUIET || '',
    /** Retired by brandName: still read as the name for one release (D355) */
    appName: process.env.NUXT_PUBLIC_APP_NAME || process.env.NUXT_APP_NAME || '',
    appEnv: process.env.NODE_ENV,
    appRepo: process.env.NUXT_APP_REPO,
    appNotifyEmail: process.env.NUXT_APP_NOTIFY_EMAIL,
    appContactEmail: process.env.NUXT_APP_CONTACT_EMAIL,
    /** Guests can plan and pay (slice 3). Until then every theme page takes sign-ups (#26) */
    bookingOpen: process.env.NUXT_PUBLIC_BOOKING_OPEN === 'true',
    /** When booking opens, in guests' words */
    bookingOpensText: process.env.NUXT_PUBLIC_BOOKING_OPENS_TEXT || 'February 2027',
    /** Support WhatsApp number, digits with country code (PRD: site configuration). Josh's number is a placeholder until the business line exists (#189) */
    supportWhatsapp: process.env.NUXT_PUBLIC_SUPPORT_WHATSAPP || '233242706972',
    /** Who sells site bookings, named on the Book sheet, booking pages, the footer and receipts (D6, D62). Set in Railway; there is no default (D141) */
    sellerName: process.env.NUXT_PUBLIC_SELLER_NAME || '',
    /** Web push's public key (VAPID, #246, D149): the browser needs it to subscribe; empty hides "Remind me on this phone" */
    pushKey: process.env.NUXT_PUBLIC_PUSH_KEY || '',
    
    auth: {
      redirectUserTo: '/admin',
      redirectGuestTo: '/signin',
      subscriptionRequiredRedirect: '/upgrade',
      publicPages: ['/signin', '/signup', '/pricing', '/upgrade', '/forgot-password', '/reset-password', '/accept-invitation', '/']
    }
  }
})

if (typeof useRuntimeConfig !== 'undefined') {
  runtimeConfigInstance = useRuntimeConfig()
} else {
  // for cli: npm run auth:schema
  config()
  runtimeConfigInstance = generateRuntimeConfig() as NitroRuntimeConfig
}

export const runtimeConfig = runtimeConfigInstance

/**
 * True on a long-running Node server (Railway): share one database pool, one
 * auth instance and Redis. False only on Cloudflare Workers, where each request
 * needs its own connections. The starter compared `runtimeConfig.preset` with
 * 'node-server', but that value is fixed at build time and was empty on
 * Railway, so every request built a new pool and auth instance and leaked
 * connections until the server died. See docs/decisions.md D20.
 */
export function isNodeServer(): boolean {
  const preset = String(runtimeConfig?.preset || process.env.NUXT_NITRO_PRESET || process.env.NITRO_PRESET || '')
  return !preset.startsWith('cloudflare')
}
