/** A photo shrunk in the browser before upload: a large copy, a thumbnail and a local preview URL. */
export interface PreparedImage {
  full: Blob
  thumb: Blob
  preview: string
}

function draw(img: HTMLImageElement, max: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('This browser cannot resize photos.'))
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not save the photo.'))),
      'image/jpeg',
      quality,
    )
  })
}

export async function prepareImage(file: File): Promise<PreparedImage> {
  const source = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = source
    try {
      await img.decode()
    } catch {
      throw new Error(`"${file.name}" could not be opened. Use a JPEG or PNG photo.`)
    }
    const full = await draw(img, 1600, 0.82)
    const thumb = await draw(img, 480, 0.75)
    return { full, thumb, preview: URL.createObjectURL(thumb) }
  } finally {
    URL.revokeObjectURL(source)
  }
}

/** crypto.randomUUID only exists on https/localhost; phones on the local network use plain http. */
export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
