/**
 * Оставляем форматы, которые MuPDF декодирует сам. Остальные доступные браузеру изображения сначала
 * переводим в PNG.
 */
const NATIVE_IMAGE = /^image\/(jpeg|png|gif|bmp|tiff|x-portable-\w+|vnd\.ms-photo|jxr)$/

export async function imageBytes(file: File): Promise<Uint8Array> {
  if (NATIVE_IMAGE.test(file.type)) return new Uint8Array(await file.arrayBuffer())
  const bitmap = await createImageBitmap(file)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

/** Размер картинки в пикселях для расчёта пропорций. */
export async function imageSize(file: Blob): Promise<[number, number]> {
  const bitmap = await createImageBitmap(file)
  const size: [number, number] = [bitmap.width, bitmap.height]
  bitmap.close()
  return size
}
