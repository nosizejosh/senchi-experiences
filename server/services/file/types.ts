/**
 * @fileoverview File Service Type Definitions
 *
 * Defines interfaces and types for the file management system,
 * including storage providers and configuration options.
 *
 * @module server/services/file/types
 * @see {@link ./fileService.ts} for the service implementation
 */

import type { Buffer } from 'node:buffer'

/**
 * Interface for storage provider implementations.
 *
 * All storage backends (local, S3, R2) must implement this interface
 * to ensure consistent file operations across providers.
 */
export interface StorageProvider {
  name: string
  upload: (file: Buffer, fileName: string, mimeType: string) => Promise<{ path: string, url?: string }>
  delete: (path: string) => Promise<void>
  getUrl: (path: string) => string
  exists: (path: string) => Promise<boolean>
  /** The stored bytes, for serving a private file through the app (#267, D165); null when missing */
  read: (path: string) => Promise<Uint8Array | null>
}

/**
 * Supported storage provider types.
 *
 * - `local` - File system storage (development)
 * - `s3` - Amazon S3 or compatible
 * - `r2` - Cloudflare R2 (S3-compatible)
 */
export type StorageProviderType = 'local' | 's3' | 'r2'

/**
 * Configuration for the file manager service.
 *
 * Loaded from runtime config and controls storage provider selection,
 * file size limits, allowed MIME types, and rate limiting.
 */
export interface FileManagerConfig {
  storage: {
    provider: StorageProviderType
    local?: {
      uploadDir: string
      publicPath: string
    }
    s3?: {
      region: string
      accessKeyId: string
      secretAccessKey: string
      bucketName: string
      publicUrl?: string
      endpoint?: string
    }
    r2?: {
      accountId: string
      accessKeyId: string
      secretAccessKey: string
      bucketName: string
      publicUrl?: string
    }
  }
  maxFileSize?: number
  allowedMimeTypes?: string[]
  uploadRateLimit?: {
    maxUploadsPerWindow: number
    windowSizeMinutes: number
  }
}
