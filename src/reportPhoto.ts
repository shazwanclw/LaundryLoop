/** Makes a small copy of a photo to send with a report. */
export async function makePhotoPreview(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('Choose a JPG, PNG or WebP photo under 5 MB.')
  }
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This photo could not be opened. Try a different image.')
  })
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The photo preview is unavailable in this browser.')
    for (const [maxEdge, quality] of [
      [520, 0.78],
      [400, 0.68],
      [280, 0.58],
    ]) {
      const scale = Math.min(1, maxEdge / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const preview = canvas.toDataURL('image/jpeg', quality)
      if (preview.length <= 64_000) return preview
    }
    throw new Error('This photo is too large to upload. Take a closer photo or continue without it.')
  } finally {
    image.close()
  }
}
