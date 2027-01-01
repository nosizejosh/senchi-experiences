/**
 * Names the browser tab after the dashboard page (#77): "<page> · <organisation>",
 * finished by the app's title template. Pages that call useHead({ title })
 * themselves take precedence.
 */
const LABELS: Record<string, string> = {
  'system': 'System',
  'audit-log': 'Audit log',
  'db-stats': 'Database stats',
  'split-payment': 'Groups and split payment',
  'rules': 'Rules',
  'approvals': 'Approvals',
  'costs': 'Costs and cash',
  'control-room': 'Control room',
  'corrective-actions': 'Corrective actions',
  'weather': 'Weather',
  'reminders': 'Reminders',
  'planner': 'Planner',
  'hunts': 'Hunts',
  'bookings': 'Bookings',
  'ai-traffic': 'AI and agents',
  'host-payouts': 'Hosts\' payouts',
  'gift-cards': 'Gift cards and codes',
  'taxes': 'Taxes',
  'users': 'Users',
  'organizations': 'Organisations',
  'payments': 'Payments',
  'suggestions': 'Suggestions',
  'concierge': 'Concierge',
  'ai-desks': 'AI desks',
  'ops': 'Ops access',
  'atlas-leads': 'Atlas leads',
  'content-queue': 'Content queue',
  'themes': 'Themes',
  'access-control': 'Access control',
  'settings': 'Settings',
  'profile': 'Profile',
  'members': 'Members',
  'roles': 'Roles & permissions',
  'security': 'Security',
  'inbox': 'Inbox',
  'guests': 'Guests',
  'files': 'Files',
  'catalogue': 'Catalogue',
  // Partner pages (#64)
  'partner': 'To answer',
  'trips': 'Trips',
  'drivers': 'Drivers',
  // Cars for hire (#1118)
  'cars': 'Your cars',
  'fleet': 'Cars for hire',
  'trip-days': 'Trip days',
  'money': 'Your money'
}

export function usePageTitle() {
  const route = useRoute()
  const { profile } = useOrgProfile()
  const title = computed(() => {
    const segments = route.path.split('/').filter(Boolean)
    const parts = segments[0] === 'admin' ? segments.slice(2) : segments.slice(1) // drop /admin/<org> (D30)
    const last = parts.at(-1)
    const page = last ? (LABELS[last] ?? last.replace(/-/g, ' ').replace(/^\w/, c => c.toUpperCase())) : 'Home'
    const org = profile.value?.name
    return org ? `${page} · ${org}` : page
  })
  useHead({ title })
}
