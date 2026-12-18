import { getCodeSettings } from '../../utils/codeSettings'

/**
 * GET /api/codes/site — the settings the guest site needs (#62, D170, D171):
 * the link window, whether gift cards are sold, and the friend's referral
 * offer. Public, no personal data; cached for a minute.
 */
export default defineEventHandler(async (event) => {
  const { settings } = await getCodeSettings()
  setHeader(event, 'cache-control', 'public, max-age=60')
  return {
    linkDays: settings.affiliate.linkDays,
    giftCardsSelling: settings.giftCards.selling,
    referral: settings.referral.enabled ? { friendOffPesewas: settings.referral.friendOffPesewas, friendMinPesewas: settings.referral.friendMinPesewas } : null
  }
})
