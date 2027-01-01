/**
 * The organisation in the URL (/<slug>/…): its kinds, join history and the
 * signed-in user's role in it (D25). The dashboard menu and settings use it.
 */
export interface OrgProfile {
  id: string
  name: string
  slug: string
  isPlatform: boolean
  isHost: boolean
  isPartner: boolean
  joinedAs: 'platform' | 'host' | 'partner' | 'organiser'
  joinedVia: 'bootstrap' | 'platform' | 'self_signup'
  joinedAt: string
  hostSince: string | null
  partnerSince: string | null
  myRole: string | null
  hostRequest: { id: string, status: 'pending' | 'approved' | 'declined', createdAt: string, decidedAt: string | null } | null
  /** 82Brands' own: a sys-admin, or someone on the duty roster (#1112) */
  tripDays: boolean
  /** Hires out cars and works with 82Brands alone (#1120) */
  carOwner: boolean
  /** A business that signed itself up: where its application stands (#68); null for the rest */
  application: { status: 'draft' | 'submitted' | 'changes' | 'approved' | 'declined', kind: 'host' | 'creator' | 'organiser' | 'rides' } | null
}

export function useOrgProfile() {
  const route = useRoute()
  const slug = computed(() => route.params.tenant_slug as string | undefined)
  const { data, refresh, pending } = useFetch<OrgProfile | null>('/api/org/profile', {
    key: computed(() => `org-profile-${slug.value}`),
    query: computed(() => ({ slug: slug.value })),
    immediate: !!slug.value,
    default: () => null,
    watch: [slug]
  })
  return { profile: data, refresh, pending }
}
