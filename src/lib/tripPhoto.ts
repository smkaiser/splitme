export const MAX_PHOTO_INPUT_BYTES = 25 * 1024 * 1024
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024
const MAX_DIMENSION = 2560

export async function prepareTripPhoto(file: File): Promise<File> {
  if (file.size > MAX_PHOTO_INPUT_BYTES) {
    throw new Error('Image is too large (max 25 MB).')
  }
  if (file.size <= MAX_UPLOAD_BYTES) return file

  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Could not read the image. Please choose another photo.'))
      image.src = url
    })
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error('Image has invalid dimensions.')
    }

    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Photo resizing is not supported in this browser.')

    const scale = Math.min(1, MAX_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight))
    let width = Math.max(1, Math.round(image.naturalWidth * scale))
    let height = Math.max(1, Math.round(image.naturalHeight * scale))

    while (true) {
      canvas.width = width
      canvas.height = height
      // JPEG has no transparency; composite transparent images onto white.
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      context.drawImage(image, 0, 0, width, height)

      for (const quality of [0.9, 0.75, 0.6]) {
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(result => {
            if (result) resolve(result)
            else reject(new Error('Could not compress the photo. Please choose another image.'))
          }, 'image/jpeg', quality)
        })
        if (blob.size <= MAX_UPLOAD_BYTES) {
          return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: blob.type })
        }
      }

      if (width === 1 && height === 1) {
        throw new Error('Could not reduce the photo to 2 MB. Please choose another image.')
      }
      width = Math.max(1, Math.floor(width * 0.75))
      height = Math.max(1, Math.floor(height * 0.75))
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}
