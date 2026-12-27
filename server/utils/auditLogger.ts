/**
 * @fileoverview The starter's audit log, now beside the one event log
 *
 * New code calls `trace()` (docs/code/69-traceability.md). The calls that
 * were here before keep working: the row they always wrote, and an event with
 * what of it may be kept (#990, D402). They move over in #989's slice 5.
 */

import { auditLog } from '../database/schema'
import { getDB } from './db'
import { trace } from '../../layers/activity/server/utils/trace'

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
  /** What changed, field by field: for the event alone (#990); the row's words are in `details` */
  change?: Array<{ field: string, before?: unknown, after?: unknown }>
}

/**
 * Logs an audit event to the database.
 */
export async function logAuditEvent(entry: AuditLogEntry) {
  let auditId: number | null = null
  try {
    const db = getDB()
    const [row] = await db.insert(auditLog).values({
      userId: entry.userId,
      category: entry.category,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      ipAddress: entry.ipAddress,
      userAgent: entry.userAgent,
      status: entry.status || 'success',
      details: entry.details
    }).returning({ id: auditLog.id })
    auditId = row?.id ?? null
  } catch (error) {
    console.error('[AuditLogger] Failed to log event:', error)
  }
  await trace({
    action: entry.action,
    category: entry.category,
    outcome: entry.status,
    userId: entry.userId,
    subject: entry.targetType ? { type: entry.targetType, id: entry.targetId } : undefined,
    facts: detailsOf(entry.details),
    change: entry.change,
    auditId
  })
}

/** Details written as JSON; a sentence (an error's words) has nothing an event may hold */
function detailsOf(details: string | undefined): Record<string, unknown> | null {
  if (!details?.startsWith('{')) return null
  try { return JSON.parse(details) as Record<string, unknown> } catch { return null }
}
