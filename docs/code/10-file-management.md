# File Management

This document covers the file upload system, storage providers, and file management service.

## Organisation files (#267, D164, D165) — read this first

Each organisation (host, partner, the platform) has its own file store for documents and photos. The starter's open `/api/file` routes are gone; everything below "Storage Providers" describes the providers it still uses.

- **Table:** `file.organization_id` (nullable: rows from before #267 have none and are read by sys-admins only through `/api/admin/list/file`). RLS `file_select_member` lets members read their organisation's rows; the starter's own-upload policies stay. `file_id_org_unique (id, organization_id)` lets a tenant table point at a file of its own organisation only (a composite foreign key, as `partner_check` does in #136).
- **Who:** owners, admins and sys-admins (`requireOrgFiles()` in `layers/files/server/utils/orgFiles.ts`, `canUseOrgFiles()` in `layers/files/shared/utils/orgFiles.ts`). Members are refused: documents can hold personal details. The page `/admin/<org>/files` is refused the same way on the server (`server/middleware/1.org-context.ts`) and in in-app navigation (`auth.global.ts`), and **Files** shows in the menu only for them.
- **Routes** (all `?slug=<organisation>`; listed in `scripts/api-cross-tenant-routes.mjs`):
  - `GET /api/org/files` — the list, newest first: id, name, type, size, when, who. Never a path or link.
  - `POST /api/org/files` — multipart, one file. The type is told by the first bytes (`sniffFileType()`): PDF, JPEG, PNG or WebP, else 415; 10 MB, else 413; the upload rate limit applies. Stored at `org/<organisation id>/<YYYY-MM>/<new id>.<ext>`; the shown name is cleaned (`safeFileName()`). The audit log keeps type and size, not the name.
  - `GET /api/org/files/:id` — the bytes, `inline`, with the recognised type, `nosniff` and `private, no-store`. Another organisation's id is 404.
  - `DELETE /api/org/files/:id` — archives: `is_active = false`, the stored copy is kept.
  - `GET /api/admin/files/archived?slug=` and `POST /api/admin/files/destroy` — sys-admins only (the second also needs two-step sign-in): list an organisation's archived files with what still points at each, and destroy one for good (#494, D190): `layers/files/server/utils/destroyFile.ts`. The stored copy is deleted, then the row's name, link and path are blanked (an empty `path` means destroyed, `isDestroyed()`); refused while a current check, licence, insurance, safety document, agreement or product photo points at it. The audit keeps no name.
- **Store (D165):** a private Supabase Storage bucket in the staging and production Supabase projects, through Supabase's S3 endpoint with the server's S3 keys (they bypass Storage's own policies, so the app's checks are the gate). `S3CompatibleStorageProvider.read()` fetches with those keys, so the bucket never needs to be public and no signed links exist. On Railway (`RAILWAY_*` variables present) the local provider is refused with 503, because a deploy wipes the disk; CI and development use the local folder.

### Staff profile photos (#501, D296)

- `POST` and `DELETE /api/profile/photo` (the signed-in person's own; `layers/files/server/api/profile/`), `GET /api/people/:userId/photo/:photoId` (teammates and sys-admins, else 404).
- `drawStaffPhoto()` (`layers/files/server/utils/staffPhoto.ts`): `sniffFileType()`, then sharp: `rotate()` from the photo's own tag, a 256-pixel square, WebP; metadata is left behind. Refuses over 50 megapixels before decoding.
- `setStaffPhoto()` stores the new copy at `people/<user id>/<photo id>.webp`, points `user.image` at it through Better-Auth's own adapter (which refreshes the person's cached sessions), then deletes the old copy; one change at a time per person. `deleteStaffPhoto()` also runs when a person is deleted (`server/utils/removeUser.ts`).
- Not in the `file` table: that is an organisation's store, listed to its owners (D164).
- Check: `scripts/staff-photo-check.mjs`.

### Partners' listing photos (#744, D324)

- `POST /api/partner/:slug/listings/:id/photos` (the partner's owners and admins, while the listing can still be changed) answers `{ src }`; the photo is on the listing once the form is saved. `GET /api/photos/:id/:width.webp` serves it.
- Intake shared with staff photos: `readOnePhoto()` and `redrawPhoto()` (`layers/files/server/utils/photoUpload.ts`).
- `drawGuestPhoto()` and `storeGuestPhoto()` (`guestPhoto.ts`) keep `photos/<photo id>/{480,750,1080,1600}.webp`, never larger than what was sent; `OWN_PHOTO_WIDTHS` (`layers/catalogue/shared/utils/photos.ts`).
- Rules (`layers/catalogue/server/utils/listingPhotos.ts`): `allowedPhotos()` (which addresses a listing may hold), `photoAudience()` (who sees one), `sweepListingPhotos()` (the job `catalogue.photo-sweep`, 03:41: unused for a day, the stored copies first, then the row).
- Check: `scripts/partner-photos-days-check.mjs`.

### Scouts' photos (#1103, D444)

- `POST /api/scout/:slug/prospects/:id/photos`, `GET` and `DELETE …/photos/:photoId` (the prospect's scout; taken off only until the pack is sent), `GET /api/admin/scouts/photos/:id` (sys-admins).
- `drawFieldPhoto()` (`layers/files/server/utils/fieldPhoto.ts`): 2,048 pixels at most on the longer side, WebP, metadata left behind; the phone makes it that size first. Kept at `org/<organisation>/scout/<prospect>/<photo>.webp`, with its row in `field_photo`, not in `file`.
- `destroyFieldPhoto()` tries three times and logs the key of a copy the store won't delete.
- Rules: `layers/field/server/utils/packs.ts`, `docs/code/74-scouts.md`. Check: `scripts/scout-check.mjs`.

### Setting up the store (Josh, once per environment)

1. Supabase → the project (staging, later production) → **Storage** → **New bucket**: name `senchi-files`, **Public bucket off**.
2. **Storage → S3 Configuration** (Settings): copy the **Endpoint** (`https://<project-ref>.storage.supabase.co/storage/v1/s3`) and the **Region**; **New access key**, copy the key id and secret once.
3. Railway → the service → **Variables**: `NUXT_APP_STORAGE=s3`, `NUXT_S3_ENDPOINT=<endpoint>`, `NUXT_S3_REGION=<region>`, `NUXT_S3_BUCKET_NAME=senchi-files`, `NUXT_S3_ACCESS_KEY_ID`, `NUXT_S3_SECRET_ACCESS_KEY`. Leave `NUXT_S3_PUBLIC_URL` empty. The service restarts.
4. In the back office, **Files** → **Add a file** with any small PDF, open it, remove it.

Cost: the free plan includes 1 GB of files and up to 50 MB per upload; Pro (production, D132) includes 100 GB. No new spend.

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

The starter's `POST /api/file/upload` and `DELETE /api/file/[id]` were removed in #267 (D164): any signed-in person could write to the store. Use the organisation routes above.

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
| `layers/files/server/api/org/files/` | Organisation file routes (#267) |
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
