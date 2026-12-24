import { liveBrands } from '../utils/hostBrand'

/**
 * GET /api/brands — public (#142, D304): which storefront pages show a host's
 * brand, and it: name, logo, colours, heading font, corners. Empty while no
 * host has the add-on on. Nothing about billing.
 */
export default defineEventHandler(async () => ({ brands: await liveBrands() }))
