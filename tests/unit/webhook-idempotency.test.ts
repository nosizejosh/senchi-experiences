import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock dependencies
vi.mock('../../server/database/schema', () => ({
  processedWebhook: {
    eventId: 'event_id',
    provider: 'provider',
    eventType: 'event_type',
    payload: 'payload',
    processedAt: 'processed_at'
  }
}))

vi.mock('../../server/utils/db', () => ({
  useDB: vi.fn()
}))

vi.mock('uuid', () => ({
  v7: vi.fn().mockReturnValue('mock-uuid-v7')
}))

// Import mocked modules
import { useDB } from '../../server/utils/db'

const mockUseDB = useDB as ReturnType<typeof vi.fn>

describe('Webhook Idempotency', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
  })

  describe('isWebhookProcessed', () => {
    it('should return false when webhook not found', async () => {
      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([])
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { isWebhookProcessed } = await import('../../server/utils/webhookIdempotency')
      const result = await isWebhookProcessed('evt_123', 'paystack')

      expect(result).toBe(false)
    })

    it('should return true when webhook already processed', async () => {
      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ eventId: 'evt_123', provider: 'paystack' }])
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { isWebhookProcessed } = await import('../../server/utils/webhookIdempotency')
      const result = await isWebhookProcessed('evt_123', 'paystack')

      expect(result).toBe(true)
    })
  })

  describe('markWebhookProcessed', () => {
    it('should insert webhook record', async () => {
      const mockDb = {
        insert: vi.fn().mockReturnThis(),
        values: vi.fn().mockResolvedValue({})
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { markWebhookProcessed } = await import('../../server/utils/webhookIdempotency')
      await markWebhookProcessed('evt_123', 'paystack', 'charge.success', { test: true })

      expect(mockDb.insert).toHaveBeenCalled()
      expect(mockDb.values).toHaveBeenCalledWith(
        expect.objectContaining({
          eventId: 'evt_123',
          provider: 'paystack',
          eventType: 'charge.success'
        })
      )
    })

    it('should handle payload serialization', async () => {
      const mockDb = {
        insert: vi.fn().mockReturnThis(),
        values: vi.fn().mockResolvedValue({})
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { markWebhookProcessed } = await import('../../server/utils/webhookIdempotency')
      await markWebhookProcessed('evt_123', 'paystack', 'refund.processed', { customerId: 'cus_123' })

      expect(mockDb.values).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: JSON.stringify({ customerId: 'cus_123' })
        })
      )
    })
  })

  describe('processWebhookIdempotent', () => {
    it('should skip already processed webhooks', async () => {
      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ eventId: 'evt_123' }])
      }
      mockUseDB.mockResolvedValue(mockDb)

      const handler = vi.fn()

      const { processWebhookIdempotent } = await import('../../server/utils/webhookIdempotency')
      const result = await processWebhookIdempotent('evt_123', 'paystack', 'test.event', handler)

      expect(result.processed).toBe(false)
      expect(result.skipped).toBe(true)
      expect(handler).not.toHaveBeenCalled()
    })

    it('should process new webhooks and mark as processed', async () => {
      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([]),
        insert: vi.fn().mockReturnThis(),
        values: vi.fn().mockResolvedValue({})
      }
      mockUseDB.mockResolvedValue(mockDb)

      const handler = vi.fn().mockResolvedValue(undefined)

      const { processWebhookIdempotent } = await import('../../server/utils/webhookIdempotency')
      const result = await processWebhookIdempotent('evt_456', 'paystack', 'test.event', handler)

      expect(result.processed).toBe(true)
      expect(result.skipped).toBe(false)
      expect(handler).toHaveBeenCalled()
      expect(mockDb.insert).toHaveBeenCalled()
    })

    it('should throw error if handler fails', async () => {
      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([])
      }
      mockUseDB.mockResolvedValue(mockDb)

      const handler = vi.fn().mockRejectedValue(new Error('Handler failed'))

      const { processWebhookIdempotent } = await import('../../server/utils/webhookIdempotency')

      await expect(
        processWebhookIdempotent('evt_789', 'paystack', 'test.event', handler)
      ).rejects.toThrow('Handler failed')
    })

    it('should not mark as processed if handler fails', async () => {
      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([]),
        insert: vi.fn().mockReturnThis(),
        values: vi.fn().mockResolvedValue({})
      }
      mockUseDB.mockResolvedValue(mockDb)

      const handler = vi.fn().mockRejectedValue(new Error('Handler failed'))

      const { processWebhookIdempotent } = await import('../../server/utils/webhookIdempotency')

      try {
        await processWebhookIdempotent('evt_789', 'paystack', 'test.event', handler)
      } catch {
        // Expected to throw
      }

      // Insert should not have been called since handler failed
      expect(mockDb.insert).not.toHaveBeenCalled()
    })
  })

  describe('Provider Support', () => {
    it('should work with paystack provider', async () => {
      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([])
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { isWebhookProcessed } = await import('../../server/utils/webhookIdempotency')
      await isWebhookProcessed('evt_paystack_123', 'paystack')

      expect(mockDb.where).toHaveBeenCalled()
    })

    it('should work with resend provider', async () => {
      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([])
      }
      mockUseDB.mockResolvedValue(mockDb)

      const { isWebhookProcessed } = await import('../../server/utils/webhookIdempotency')
      await isWebhookProcessed('evt_resend_123', 'resend')

      expect(mockDb.where).toHaveBeenCalled()
    })
  })
})
