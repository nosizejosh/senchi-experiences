import { FIELD_PHOTO_EDGE } from '../../../files/shared/utils/fieldPhoto'

/** A photo made smaller on the phone (#1103), so it can be kept and sent on a weak signal: at most `edge` pixels a side, as JPEG, upright. Drawing it again also leaves out where it was taken */
export async function smallerPhoto(file: Blob, edge = FIELD_PHOTO_EDGE, quality = 0.82): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, edge / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  img.close()
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', quality))
  if (!blob) throw new Error('not drawn')
  return blob
}
