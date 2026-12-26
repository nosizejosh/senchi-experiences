import type { AvatarProps } from '@nuxt/ui'

export type UserStatus = 'subscribed' | 'unsubscribed' | 'bounced'
export type SaleStatus = 'paid' | 'failed' | 'refunded'

export interface User {
  id: number
  name: string
  email: string
  avatar?: AvatarProps
  status: UserStatus
  location: string
}

export interface Member {
  name: string
  username: string
  role: 'member' | 'owner'
  avatar: AvatarProps
}

export interface Stat {
  title: string
  icon: string
  value: number | string
  variation: number
  formatter?: (value: number) => string
}

export interface Sale {
  id: string
  date: string
  status: SaleStatus
  email: string
  amount: number
}

export interface Notification {
  id: number
  unread?: boolean
  sender: User
  body: string
  date: string
}

export type Period = 'daily' | 'weekly' | 'monthly'

export interface Range {
  start: Date
  end: Date
}

/** A host's Home figures, from GET /api/host/:slug/home (#45, D104); amounts in pesewas */
export interface HomeFigures {
  from: string
  to: string
  period: Period
  bookings: { value: number, change: number | null }
  guests: { value: number, change: number | null }
  collected: { pesewas: number, change: number | null }
  attention: { count: number, pesewas: number }
  series: Array<{ date: string, pesewas: number }>
  latest: Array<{ code: string, date: string, status: string, contactName: string, totalPesewas: number | null, theme: string, createdAt: string }>
}

/** The 82Brands Home's figures across every host, from GET /api/admin/platform/home (#524, D188); amounts in pesewas */
export interface PlatformHomeFigures {
  from: string
  to: string
  period: Period
  bookings: { value: number, change: number | null }
  collected: { pesewas: number, change: number | null }
  /** 82Brands' margin: the guest's price less the partner's net rate on partner stops; never shown to hosts (D35) */
  margin: { pesewas: number, change: number | null, /** What hosts are charged, in it (#807): 0 until 82Brands sets one */ commissionPesewas?: number, subscriptionPesewas?: number }
  /** What is owed to partners and not yet paid: payouts owed, sending, waiting for a code or failed */
  payoutsDue: { count: number, pesewas: number }
  attention: { count: number, pesewas: number }
  series: Array<{ date: string, collectedPesewas: number, marginPesewas: number }>
  latest: Array<{ code: string, hostName: string, hostSlug: string, date: string, status: string, totalPesewas: number | null }>
}
