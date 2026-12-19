import { getCodeSettings } from '../../utils/codeSettings'
import { giftCardView } from '../../utils/giftCards'
import { getTaxSettings } from '../../../../catalogue/server/utils/taxSettings'
import { cardSaleRates } from '../../../../catalogue/shared/utils/tax'

/**
 * GET /api/gift/:token — a gift card's own page, by its signed link (D170):
 * the amount, what's left, the use-by date, the message, and the code once
 * Paystack confirmed the purchase. Never the buyer's contact. `token=buy`
 * answers the amounts on sale instead (the buy page's presets and range),
 * and, while cards are taxed at the sale, the rates on the card's kind and
 * which guests see (`cardSaleRates()`), never the tax settings themselves.
 */
export default defineEventHandler(async (event) => {
  const token = String(getRouterParam(event, 'token') ?? '')
  setHeader(event, 'cache-control', 'private, no-store')
  if (token === 'buy') {
    const g = (await getCodeSettings()).settings.giftCards
    // Cards taxed at the sale (#568, D215): what the page needs to show the taxes in the amount chosen, before paying
    const saleTax = cardSaleRates((await getTaxSettings()).settings)
    return { selling: g.selling, presetsPesewas: g.presetsPesewas, minPesewas: g.minPesewas, maxPesewas: g.maxPesewas, validMonths: g.validMonths, refundDays: g.refundDays, saleTax }
  }
  const view = await giftCardView(token)
  if (!view) throw createError({ statusCode: 404, statusMessage: 'Gift card not found' })
  return view
})
