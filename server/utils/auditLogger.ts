/**
 * @fileoverview Audit Logging Utilities
 */

import { auditLog } from '../database/schema'
import { getDB } from './db'

interface AuditLogEntry {
  userId?: string
  category: string
  action: string
  targetType?: string
  targetId?: string
  ipAddress?: string
  userAgent?: string
  status?: 'success' | 'failure' | 'pending' | 'held'
  details?: string
}

/**
 * Logs an audit event to the database.
 */
export async function logAuditEvent(entry: AuditLogEntry) {
  try {
    const db = getDB()
    await db.insert(auditLog).values({
      userId: entry.userId,
      category: entry.category,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      ipAddress: entry.ipAddress,
      userAgent: entry.userAgent,
      status: entry.status || 'success',
      details: entry.details
    })
  } catch (error) {
    console.error('[AuditLogger] Failed to log event:', error)
  }
}
