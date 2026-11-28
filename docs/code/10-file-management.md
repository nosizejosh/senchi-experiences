# File Management

This document covers the file upload system, storage providers, and file management service.

## Table of Contents

- [Overview](#overview)
- [Storage Providers](#storage-providers)
- [File Service](#file-service)
- [API Endpoints](#api-endpoints)
- [Frontend Integration](#frontend-integration)
- [Rate Limiting](#rate-limiting)
- [Key Files](#key-files)

---

## Overview

The file management system supports multiple storage backends:

| Provider | Use Case | Configuration |
|----------|----------|---------------|
| **Local** | Development | File system storage |
| **Cloudflare R2** | Production | S3-compatible object storage |
| **AWS S3** | Production | Amazon S3 |

---

## Storage Providers

### Provider Interface

**File:** `server/services/file/types.ts`

```typescript
export interface StorageProvider {
  name: string
  upload: (file: Buffer, fileName: string, mimeType: string) => Promise<{ path: string, url?: string }>
  delete: (path: string) => Promise<void>
  getUrl: (path: string) => string
  exists: (path: string) => Promise<boolean>
}

export type StorageProviderType = 'local' | 's3' | 'r2'
```

### Factory Pattern

**File:** `server/services/file/storage/factory.ts`

```typescript
export async function createStorageProvider(config: FileManagerConfig['storage']): Promise<StorageProvider> {
  switch (config.provider) {
    case 'local':
      return new LocalStorageProvider(config.local.uploadDir, config.local.publicPath)
    case 's3':
      return new S3CompatibleStorageProvider({ provider: 's3', ...config.s3 })
    case 'r2':
      return new S3CompatibleStorageProvider({ provider: 'r2', ...config.r2 })
    default:
      throw new Error(`Unsupported storage provider: ${config.provider}`)
  }
}
```

### Configuration

**Environment Variables:**

```env
# Storage provider selection
NUXT_APP_STORAGE=local  # 'local', 's3', or 'r2'

# Local storage (development)
NUXT_LOCAL_UPLOAD_DIR=./uploads
NUXT_LOCAL_PUBLIC_PATH=/uploads

# AWS S3
NUXT_S3_REGION=us-east-1
NUXT_S3_ACCESS_KEY_ID=your-access-key
NUXT_S3_SECRET_ACCESS_KEY=your-secret-key
NUXT_S3_BUCKET_NAME=your-bucket
NUXT_S3_PUBLIC_URL=https://your-bucket.s3.amazonaws.com

# Cloudflare R2
NUXT_CF_ACCOUNT_ID=your-account-id
NUXT_CF_ACCESS_KEY_ID=your-access-key
NUXT_CF_SECRET_ACCESS_KEY=your-secret-key
NUXT_CF_R2_BUCKET_NAME=your-bucket
NUXT_CF_R2_PUBLIC_URL=https://your-bucket.r2.dev

# File limits
NUXT_FILE_MAX_SIZE=10485760  # 10MB in bytes
NUXT_FILE_ALLOWED_TYPES=image/jpeg,image/png,application/pdf
NUXT_FILE_RATE_LIMIT_MAX=100
NUXT_FILE_RATE_LIMIT_WINDOW=1
```

---

## File Service

**File:** `server/services/file/fileService.ts`

### Core Operations

```typescript
export class FileService {
  constructor(storage: StorageProvider) {
    this.storage = storage
  }

  // Upload file to storage and create database record
  async uploadFile(
    fileBuffer: Buffer,
    originalName: string,
    mimeType: string,
    uploadedBy?: string
  ): Promise<FileRecord>

  // Get file by ID
  async getFile(id: string): Promise<FileRecord | null>

  // Delete file from storage and database
  async deleteFile(id: string, userId?: string): Promise<boolean>

  // Get files by user
  async getFilesByUser(userId: string, limit?: number, offset?: number): Promise<FileRecord[]>
}
```

### File Naming

Files are stored with a date-based directory structure:
```
YYYY-MM-DD/uuid.ext
```

Example: `2024-01-15/01952a3b-4c5d-7e8f-9012-abcdef123456.jpg`

---

## API Endpoints

### Upload File

**Endpoint:** `POST /api/file/upload`

**File:** `server/api/file/upload.post.ts`

```typescript
// Request: multipart/form-data with single 'file' field
// Response:
{
  success: true,
  file: FileRecord
}
```

**Error Codes:**
- `400` - No file provided or multiple files
- `413` - File too large
- `415` - MIME type not allowed
- `429` - Rate limit exceeded

### Delete File

**Endpoint:** `DELETE /api/file/[id]`

**File:** `server/api/file/[id].delete.ts`

```typescript
// Response:
{
  success: true,
  message: 'File deleted successfully'
}
```

**Authorization:** Owner or admin only.

---

## Frontend Integration

### Files Layer

The files layer (`layers/files`) provides:
- File management page at `/:tenant_slug/files`
- `useFileManager` composable
- `FileUploadModal` component

### useFileManager Composable

**File:** `layers/files/app/composables/useFileManager.ts`

```typescript
const { uploading, error, uploadToServer, uploadMultipleFiles } = useFileManager({
  maxSize: 10 * 1024 * 1024,  // 10MB
  allowedTypes: ['image/jpeg', 'image/png'],
  onSuccess: (file) => console.log('Uploaded:', file),
  onError: (err) => console.error('Failed:', err)
})

// Upload single file
const file = await uploadToServer(selectedFile)

// Upload multiple files
const results = await uploadMultipleFiles(fileList)
```

### FileUploadModal Component

```vue
<FilesFileUploadModal
  v-model:open="isUploadModalOpen"
  @uploaded="refresh"
/>
```

---

## Rate Limiting

**File:** `server/services/file/rateLimiter.ts`

Rate limiting uses the cache client (Redis/hubKV/in-memory) to track uploads per user within a time window.

```typescript
const rateLimiter = new UploadRateLimiter(
  windowSizeMinutes,  // Time window
  maxUploadsPerWindow // Max uploads allowed
)

const { allowed, currentCount } = await rateLimiter.checkAndIncrement(userId)
```

**Default:** 100 uploads per minute per user.

---

## Database Schema

**File:** `server/database/schema/file.ts`

```typescript
export const file = pgTable('file', {
  id: uuid('id').primaryKey(),
  originalName: text('original_name').notNull(),
  fileName: text('file_name').notNull(),      // YYYY-MM-DD/uuid.ext
  mimeType: text('mime_type').notNull(),
  fileType: text('file_type').notNull(),      // 'image', 'video', etc.
  size: integer('size').notNull(),
  path: text('path').notNull(),
  url: text('url'),
  storageProvider: text('storage_provider').notNull(),
  uploadedBy: uuid('uploaded_by'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
})
```

After adding the schema, run migrations:
```bash
npm run db:generate
npm run db:migrate
```

---

## Audit Logging

All file operations are logged:

| Action | Category | Details |
|--------|----------|---------|
| Upload success | file | originalName, fileName, mimeType, size, storageProvider |
| Upload failure | file | originalName, error message |
| Delete success | file | originalName, fileName |

---

## Key Files

| File | Purpose |
|------|---------|
| `server/services/file/fileService.ts` | Core file service |
| `server/services/file/types.ts` | Type definitions |
| `server/services/file/rateLimiter.ts` | Upload rate limiting |
| `server/services/file/storage/factory.ts` | Storage provider factory |
| `server/services/file/storage/local.ts` | Local file storage |
| `server/services/file/storage/s3-compatible.ts` | R2/S3 storage |
| `server/api/file/upload.post.ts` | Upload endpoint |
| `server/api/file/[id].delete.ts` | Delete endpoint |
| `server/database/schema/file.ts` | File table schema |
| `layers/files/app/composables/useFileManager.ts` | Frontend composable |
| `layers/files/app/pages/[tenant_slug]/files/index.vue` | File manager page |

---

## Related Documentation

- [Architecture Overview](./00-architecture-overview.md)
- [Audit Logging](./04-audit-logging.md) - Event tracking
- [Caching](./07-caching-and-drivers.md) - Rate limit storage
- [Configuration](./08-configuration.md) - Environment setup
- [Layers](./layers.md) - Layer architecture
