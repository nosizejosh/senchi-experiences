import type { NitroRuntimeConfig } from 'nitropack/types'
import { config } from 'dotenv'

let runtimeConfigInstance: NitroRuntimeConfig

export const generateRuntimeConfig = () => ({
  preset: process.env.NUXT_NITRO_PRESET,
  betterAuthSecret: process.env.NUXT_BETTER_AUTH_SECRET,
  // Stripe
  stripeSecretKey: process.env.NUXT_STRIPE_SECRET_KEY,
  stripeWebhookSecret: process.env.NUXT_STRIPE_WEBHOOK_SECRET,
  stripePriceIdProMonth: process.env.NUXT_STRIPE_PRICE_ID_PRO_MONTH,
  stripePriceIdProYear: process.env.NUXT_STRIPE_PRICE_ID_PRO_YEAR,
  // Polar
  polarServer: process.env.NUXT_POLAR_SERVER,
  polarAccessToken: process.env.NUXT_POLAR_ACCESS_TOKEN,
  polarWebhookSecret: process.env.NUXT_POLAR_WEBHOOK_SECRET,
  polarProductIdProMonth: process.env.NUXT_POLAR_PRODUCT_ID_PRO_MONTH,
  polarProductIdProYear: process.env.NUXT_POLAR_PRODUCT_ID_PRO_YEAR,
  // Resend
  resendApiKey: process.env.NUXT_RESEND_API_KEY,
  // Github
  githubClientId: process.env.NUXT_GH_CLIENT_ID,
  githubClientSecret: process.env.NUXT_GH_CLIENT_SECRET,
  // Google
  googleClientId: process.env.NUXT_GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.NUXT_GOOGLE_CLIENT_SECRET,
  // DB
  redisUrl: process.env.NUXT_REDIS_URL,
  databaseUrl: process.env.NUXT_DATABASE_URL,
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
    appName: process.env.NUXT_APP_NAME,
    appEnv: process.env.NODE_ENV,
    appRepo: process.env.NUXT_APP_REPO,
    appNotifyEmail: process.env.NUXT_APP_NOTIFY_EMAIL,
    appContactEmail: process.env.NUXT_APP_CONTACT_EMAIL,
    
    // Multi-provider payment configuration
    paymentProviders: process.env.NUXT_PAYMENT_PROVIDERS?.split(',').map(p => p.trim()) as ('stripe' | 'polar')[] || [process.env.NUXT_PAYMENT || 'stripe'] as ('stripe' | 'polar')[],
    defaultPaymentProvider: (process.env.NUXT_DEFAULT_PAYMENT_PROVIDER || process.env.NUXT_PAYMENT || 'stripe') as 'stripe' | 'polar',
    fallbackPaymentProviders: process.env.NUXT_FALLBACK_PAYMENT_PROVIDERS?.split(',').map(p => p.trim()) as ('stripe' | 'polar')[] || [],
    
    // Backward compatibility
    payment: process.env.NUXT_PAYMENT || 'stripe',
    
    auth: {
      redirectUserTo: '/',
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
