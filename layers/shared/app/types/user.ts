import type { User as BetterAuthUser } from 'better-auth/types'

// Enhanced User type with multiple provider customer IDs
export type User = BetterAuthUser & {
  image: string | null
  role: string | null
  banReason: string | null
  banned: string | null
  banExpires: string | null
}
