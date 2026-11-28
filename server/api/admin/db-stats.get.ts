import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireAuth } from '~~/server/utils/auth'
import { getDB } from '~~/server/utils/db'

export default defineEventHandler(async (event) => {
  // Require admin role
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'Admin access required'
    })
  }

  const db = getDB()

  try {
    // Query PostgreSQL statistics
    const statsResult = await db.execute(`
      SELECT 
        numbackends as active_backends,
        xact_commit as commits,
        xact_rollback as rollbacks,
        tup_inserted as tuples_inserted,
        tup_updated as tuples_updated,
        tup_deleted as tuples_deleted,
        conflicts,
        deadlocks,
        temp_files,
        temp_bytes,
        ROUND(100.0 * blks_hit / NULLIF(blks_hit + blks_read, 0), 2) as cache_hit_ratio
      FROM pg_stat_database 
      WHERE datname = current_database()
    `)

    const stats = statsResult.rows[0] as any

    if (!stats) {
      return {
        activeBackends: 0,
        transactions: { commits: 0, rollbacks: 0 },
        tuples: { inserted: 0, updated: 0, deleted: 0 },
        cacheHitRatio: 0,
        tempFiles: { count: 0, bytes: 0 },
        conflicts: 0,
        deadlocks: 0
      }
    }

    return {
      activeBackends: Number(stats.active_backends) || 0,
      transactions: {
        commits: Number(stats.commits) || 0,
        rollbacks: Number(stats.rollbacks) || 0
      },
      tuples: {
        inserted: Number(stats.tuples_inserted) || 0,
        updated: Number(stats.tuples_updated) || 0,
        deleted: Number(stats.tuples_deleted) || 0
      },
      cacheHitRatio: Number(stats.cache_hit_ratio) || 0,
      tempFiles: {
        count: Number(stats.temp_files) || 0,
        bytes: Number(stats.temp_bytes) || 0
      },
      conflicts: Number(stats.conflicts) || 0,
      deadlocks: Number(stats.deadlocks) || 0
    }
  } catch (error) {
    console.error('Failed to fetch DB stats:', error)
    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to fetch database statistics'
    })
  }
})
