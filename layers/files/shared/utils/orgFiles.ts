/**
 * What an organisation's file store takes (#267, D164): PDFs and photos,
 * recognised by their first bytes, never by the name or the type the
 * browser sends. Pure, so the page and the server share it.
 */
export const ORG_FILE_TYPES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
} as const

export type OrgFileType = keyof typeof ORG_FILE_TYPES

/** 10 MB: a scanned licence or a phone photo fits; Supabase's free plan caps one upload at 50 MB */
export const ORG_FILE_MAX_BYTES = 10 * 1024 * 1024

/** The type the bytes really are, or null when they are none of ORG_FILE_TYPES */
export function sniffFileType(bytes: Uint8Array): OrgFileType | null {
  const at = (i: number, ...want: number[]) => want.every((b, k) => bytes[i + k] === b)
  if (bytes.length >= 5 && at(0, 0x25, 0x50, 0x44, 0x46, 0x2D)) return 'application/pdf' // %PDF-
  if (bytes.length >= 3 && at(0, 0xFF, 0xD8, 0xFF)) return 'image/jpeg'
  if (bytes.length >= 8 && at(0, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) return 'image/png'
  if (bytes.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp' // RIFF....WEBP
  return null
}

/**
 * The name shown in the list: the uploader's own name without folders,
 * control characters or quotes, at most 120 characters, ending in the
 * extension of what the file really is.
 */
export function safeFileName(original: string, type: OrgFileType): string {
  const ext = ORG_FILE_TYPES[type]
  const base = (original.split(/[\\/]/).pop() ?? '')
    // Browsers send a quote or a line break in a name as %22, %0A, %0D (HTML's form encoding)
    .replace(/%(22|0A|0D)/gi, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F"<>]/g, '')
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .trim()
    .slice(0, 110)
  return `${base || 'file'}.${ext}`
}

/** Owners and admins of the organisation, and sys-admins, use its files; members don't (D164) */
export function canUseOrgFiles(role: string | null | undefined, isSysAdmin: boolean): boolean {
  return isSysAdmin || role === 'owner' || role === 'admin'
}

/** Running on Railway (staging or production), where the local disk is lost on every deploy */
export const filesOnRailway = (env: Record<string, string | undefined>) => !!(env.RAILWAY_ENVIRONMENT_NAME || env.RAILWAY_ENVIRONMENT || env.RAILWAY_PROJECT_ID)

/** D165: organisation files are never kept on Railway's own disk */
export const localStoreRefused = (provider: string, env: Record<string, string | undefined>) => provider === 'local' && filesOnRailway(env)

/** RFC 5987 filename*: encodeURIComponent leaves ' ( ) * as they are, which a header value may not hold */
export const contentDispositionName = (name: string) => encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
