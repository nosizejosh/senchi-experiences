/**
 * @fileoverview Database Connection Utilities
 *
 * Provides database connection management using Drizzle ORM with PostgreSQL.
 * Implements singleton pattern for node-server preset and per-request connections
 * for edge/worker deployments.
 */

import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { EventHandlerRequest, H3Event } from 'h3'
import { drizzle } from 'drizzle-orm/node-postgres'

import * as schema from '../database/schema'
import { getPgPool } from './drivers'
import { runtimeConfig } from './runtimeConfig'

const createDB = (dbSchema?: typeof schema) => {
  return drizzle({ client: getPgPool(), schema: dbSchema })
}

let db: ReturnType<typeof createDB>

/**
 * Gets a database connection without schema (for basic queries).
 */
export const getDB = () => {
  if (runtimeConfig.preset == 'node-server') {
    if (!db) {
      db = createDB()
    }
    return db
  } else {
    return createDB()
  }
}

/**
 * Gets a database connection with schema for relational queries.
 */
export const useDB = async (event?: H3Event<EventHandlerRequest>): Promise<NodePgDatabase<typeof schema>> => {
  if (event && event.context.db) {
    return event.context.db
  }
  const dbInstance = createDB(schema)
  if (event) {
    event.context.db = dbInstance
  }
  return dbInstance
}

export type TableNames = keyof typeof schema

export function isValidTable(table: string): table is TableNames {
  return table in schema
}
