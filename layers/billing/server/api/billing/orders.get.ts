/**
 * Get orders/invoices - supports both org-based and user-based billing modes
 * 
 * Org-based billing (referenceId provided):
 *   - Only org owners/admins can view payment history
 *   - Shows orders made with the org's referenceId
 * 
 * User-based billing (no referenceId):
 *   - Each user sees their own payment history
 *   - Shows orders made by the authenticated user
 */

import { eq, and } from 'drizzle-orm'
import { getAuthSession } from '#layers/billing/../../server/utils/auth'
import { runtimeConfig } from '#layers/billing/../../server/utils/runtimeConfig'
import { useDB } from '#layers/billing/../../server/utils/db'
import { member } from '#layers/billing/../../server/database/schema'
import { Polar } from '@polar-sh/sdk'

export default defineEventHandler(async (event) => {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      message: 'Unauthorized'
    })
  }

  const query = getQuery(event)
  const referenceId = query.referenceId as string | undefined
  const limit = parseInt(query.limit as string) || 20

  // Determine billing mode based on whether referenceId (org ID) is provided
  const isOrgBasedBilling = !!referenceId

  if (isOrgBasedBilling) {
    // Org-based billing: verify user is owner or admin of this organization
    const db = await useDB()
    const membership = await db
      .select()
      .from(member)
      .where(
        and(
          eq(member.userId, session.user.id),
          eq(member.organizationId, referenceId)
        )
      )
      .limit(1)

    if (!membership.length) {
      throw createError({
        statusCode: 403,
        message: 'Not a member of this organization'
      })
    }

    // Only owners and admins can view org billing/payment history
    const userRole = membership[0].role
    if (userRole !== 'owner' && userRole !== 'admin') {
      throw createError({
        statusCode: 403,
        message: 'Only owners and admins can view organization payment history'
      })
    }
  }

  // Check if Polar is configured
  if (!runtimeConfig.polarAccessToken) {
    console.warn('Polar not configured, returning empty orders')
    return { data: [] }
  }

  try {
    const polar = new Polar({
      accessToken: runtimeConfig.polarAccessToken,
      server: runtimeConfig.polarServer as 'sandbox' | 'production'
    })

    // Get the Polar customer by email (more reliable than externalId filter)
    const { result: customers } = await polar.customers.list({ email: session.user.email })

    if (!customers.items.length) {
      return { data: [] }
    }

    const customerId = customers.items[0].id

    // Fetch orders for this customer
    const { result: ordersResult } = await polar.orders.list({
      customerId,
      limit
    })

    // Filter orders based on billing mode
    let filteredOrders = ordersResult.items
    
    if (isOrgBasedBilling) {
      // Org-based: only show orders with matching referenceId
      filteredOrders = ordersResult.items.filter(order => {
        const metadata = order.metadata as Record<string, unknown> | undefined
        return metadata?.referenceId === referenceId
      })
    } else {
      // User-based: show orders without referenceId (personal orders)
      // or all orders if user wants to see everything they've purchased
      filteredOrders = ordersResult.items.filter(order => {
        const metadata = order.metadata as Record<string, unknown> | undefined
        return !metadata?.referenceId // Personal orders have no org referenceId
      })
    }

    // Map to a simpler format for the frontend
    const orders = filteredOrders.map(order => ({
      id: order.id,
      createdAt: order.createdAt,
      status: order.status,
      totalAmount: order.totalAmount,
      currency: order.currency,
      product: order.product ? {
        id: order.product.id,
        name: order.product.name
      } : null,
      invoiceUrl: null // Polar doesn't expose invoice URLs directly in order object
    }))

    return { data: orders }
  } catch (error) {
    console.error('Failed to fetch orders from Polar:', error)
    return { data: [] }
  }
})
