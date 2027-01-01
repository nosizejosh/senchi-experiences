/**
 * Every System page, in groups (#296): the one list the System tab bar
 * (`system.vue`) and the sidebar (`layers/shell/app/layouts/admin.vue`) both
 * read, so a new page can't be left out of either. Addresses stay
 * `/admin/<platform>/system/<path>`; the server's System guard (D27) is
 * unchanged. Add a new System page here.
 */
export interface SystemPage { label: string, icon: string, /** after /system/; '' is the audit log */ path: string }
export interface SystemGroup { key: 'maintenance' | 'configuration' | 'sales', label: string, icon: string, pages: SystemPage[] }

export const SYSTEM_GROUPS: SystemGroup[] = [
  {
    key: 'maintenance',
    label: 'System maintenance',
    icon: 'i-lucide-server',
    pages: [
      { label: 'Audit log', icon: 'i-lucide-scroll-text', path: '' },
      { label: 'Activity', icon: 'i-lucide-history', path: 'activity' },
      { label: 'Database stats', icon: 'i-lucide-database', path: 'db-stats' },
      { label: 'AI and agents', icon: 'i-lucide-bot', path: 'ai-traffic' },
      { label: 'Guests and data', icon: 'i-lucide-user-search', path: 'guests' },
      { label: 'Users', icon: 'i-lucide-users', path: 'users' },
      { label: 'Access control', icon: 'i-lucide-shield-check', path: 'access-control' }
    ]
  },
  {
    key: 'configuration',
    label: 'System configuration',
    icon: 'i-lucide-sliders-horizontal',
    pages: [
      { label: 'Approvals', icon: 'i-lucide-inbox', path: 'approvals' },
      { label: 'Control room', icon: 'i-lucide-gauge', path: 'control-room' },
      { label: 'Corrective actions', icon: 'i-lucide-wrench', path: 'corrective-actions' },
      { label: 'Rules', icon: 'i-lucide-list-checks', path: 'rules' },
      { label: 'Costs and cash', icon: 'i-lucide-wallet', path: 'costs' },
      { label: 'Channel cost', icon: 'i-lucide-megaphone', path: 'channel-cost' },
      { label: 'Organisations', icon: 'i-lucide-building-2', path: 'organizations' },
      { label: 'Payments', icon: 'i-lucide-credit-card', path: 'payments' },
      { label: 'Hosts\' payouts', icon: 'i-lucide-hand-coins', path: 'host-payouts' },
      { label: 'Bookings', icon: 'i-lucide-calendar-clock', path: 'bookings' },
      { label: 'Groups and split payment', icon: 'i-lucide-users-round', path: 'split-payment' },
      { label: 'Gift cards and codes', icon: 'i-lucide-gift', path: 'gift-cards' },
      { label: 'Taxes', icon: 'i-lucide-percent', path: 'taxes' },
      { label: 'Weather', icon: 'i-lucide-cloud-rain', path: 'weather' },
      { label: 'Reminders', icon: 'i-lucide-bell', path: 'reminders' },
      { label: 'Planner', icon: 'i-lucide-calendar-clock', path: 'planner' },
      { label: 'Cars for hire', icon: 'i-lucide-car-front', path: 'fleet' },
      { label: 'People around', icon: 'i-lucide-message-circle-warning', path: 'people-around' },
      { label: 'Scouts', icon: 'i-lucide-binoculars', path: 'scouts' },
      { label: 'Packs to check', icon: 'i-lucide-clipboard-check', path: 'verify' },
      { label: 'Agreements', icon: 'i-lucide-signature', path: 'agreements' },
      { label: 'Scouts\' pay', icon: 'i-lucide-banknote', path: 'scout-pay' },
      { label: 'Starter places', icon: 'i-lucide-map-pinned', path: 'starter' },
      { label: 'Atlas', icon: 'i-lucide-map', path: 'atlas' },
      { label: 'Tips', icon: 'i-lucide-lightbulb', path: 'tips' },
      { label: 'Atlas leads', icon: 'i-lucide-telescope', path: 'atlas-leads' },
      { label: 'Hunts', icon: 'i-lucide-flag', path: 'hunts' },
      { label: 'Themes', icon: 'i-lucide-palette', path: 'themes' },
      { label: 'Suggestions', icon: 'i-lucide-sparkles', path: 'suggestions' },
      { label: 'Concierge', icon: 'i-lucide-message-circle', path: 'concierge' },
      { label: 'AI desks', icon: 'i-lucide-bot-message-square', path: 'ai-desks' },
      { label: 'Ops access', icon: 'i-lucide-key-round', path: 'ops' },
      { label: 'Test Lab', icon: 'i-lucide-flask-conical', path: 'test-lab' }
    ]
  },
  {
    // Winning companies, institutions, organisers and sponsors (#1095, D439)
    key: 'sales',
    label: 'Sales',
    icon: 'i-lucide-handshake',
    pages: [
      { label: 'Pipeline', icon: 'i-lucide-kanban', path: 'pipeline' },
      { label: 'Content queue', icon: 'i-lucide-image', path: 'content-queue' }
    ]
  }
]

export const systemPageTo = (slug: string, p: SystemPage) => `/admin/${slug}/system${p.path ? `/${p.path}` : ''}`

/** The group a System address belongs to, from the part after /system/ (an unknown page counts as maintenance) */
export const systemGroupFor = (sub: string | undefined) =>
  SYSTEM_GROUPS.find(g => g.pages.some(p => p.path && p.path === sub)) ?? SYSTEM_GROUPS[0]!
