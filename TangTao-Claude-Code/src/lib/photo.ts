/** Phone photos are often over the 5 MB limit. Shrinking them here also drops the place and time hidden in the file. */
export async function smallerPhoto(f: File): Promise<Blob> {
  if (f.size < 1_000_000) return f
  try {
    const img = await createImageBitmap(f)
    const k = Math.min(1, 1800 / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); img.close()
    return await new Promise<Blob>(ok => c.toBlob(b => ok(b ?? f), 'image/jpeg', 0.85))
  } catch { return f }
}
