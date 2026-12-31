/**
 * Two pages as PlacesGH answers them. The fields are those of its published
 * schema (apps/api/src/modules/{places,areas}/schemas.ts at 9141f6a); the ids,
 * names, points and confidence of the first three places and the first town
 * were read from the live API on 31 December 2026. The rest is made up in the
 * same shape. `phone` is one string there today, and a list in the schema.
 */
const region = { id: 'GH-EP', name: 'Eastern' }
const place = (id: string, name: string, category: string, lat: number, lng: number, more: Record<string, unknown> = {}) => ({
  id, name, display_name: name, alt_names: [], category, location: { lat, lng },
  area: { region, district: { id: 'gh_ds_q6cpjs91ehrn', name: 'Lower Manya Krobo Municipal District', type: 'municipal' }, locality: { id: 'gh_lc_kmt11z8kscbq', name: 'Odumase Krobo', type: 'town' }, neighbourhood: null },
  address: 'Odumase Krobo, Eastern', digital_address: null, digital_address_center: null, bounds: null, postcode: null, plus_code: '6CQXGQWM+JR', directions_url: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
  attributes: {}, image: null, status: 'active', verification: 'unverified', confidence: 0.55, last_verified_at: null, updated_at: '2026-12-21T14:23:12.094Z', distance_m: null, ...more
})
export const PLACES_PAGE = {
  data: [
    place('gh_pl_5bn8bqg6was2', 'Cedi Beads', 'tourism.attraction', 6.1324877, 0.0126618),
    place('gh_pl_zj2sa6w6z4f0', 'Huhunya Waterfalls', 'tourism.attraction', 6.1613655, -0.1775628),
    place('gh_pl_rv4p6v8bxqqb', 'Huhunya Waterfalls', 'tourism.attraction', 6.1612107, -0.1777981),
    place('gh_pl_0a0a0a0a0a0a', 'A Made Up Lodge', 'tourism.guest_house', 6.25, 0.08, {
      attributes: { phone: '+233 24 000 0000 ; +233 20 000 0000', email: ['someone@example.com'], website: 'https://example.com' },
      image: { url: 'https://upload.wikimedia.org/x.jpg', source: 'wikimedia', license: 'CC BY-SA 4.0', attribution: 'Somebody' }
    })
  ],
  next_cursor: null as string | null
}
export const TOWNS_PAGE = {
  data: [
    { id: 'gh_lc_02bpnrabs2qs', name: 'Satawa', type: 'hamlet', location: { lat: 6.289529, lng: -0.2596647 }, population: null, region, district: { id: 'gh_ds_aaaaaaaaaaaa', name: 'Yilo-Krobo Municipal District', type: 'municipal' }, parent: null },
    { id: 'gh_lc_ckha142sg6zk', name: 'Korle Dudor', type: 'neighbourhood', location: { lat: 5.5461, lng: -0.2141 }, population: null, region: { id: 'GH-AA', name: 'Greater Accra' }, district: { id: 'gh_ds_q6cpjs91ehrn', name: 'Accra Metropolitan District', type: 'metropolitan' }, parent: { id: 'gh_lc_kmt11z8kscbq', name: 'Accra' } }
  ],
  next_cursor: null as string | null
}
