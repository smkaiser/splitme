export const MAX_PHOTO_INPUT_BYTES = 25 * 1024 * 1024
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024
const MAX_DIMENSION = 2560

export interface PhotoFraming {
  zoom: number
  x: number
  y: number
}

export function getTripPhotoCrop(imageWidth: number, imageHeight: number, framing: PhotoFraming) {
  if (![imageWidth, imageHeight, framing.zoom, framing.x, framing.y].every(Number.isFinite)
    || imageWidth <= 0 || imageHeight <= 0 || framing.zoom < 1
    || framing.x < 0 || framing.x > 1 || framing.y < 0 || framing.y > 1) {
    throw new Error('Invalid photo crop.')
  }
  const width = Math.min(imageWidth, imageHeight * 16 / 5) / framing.zoom
  const height = width * 5 / 16
  return {
    x: (imageWidth - width) * framing.x,
    y: (imageHeight - height) * framing.y,
    width,
    height
  }
}

export function panTripPhoto(imageWidth: number, imageHeight: number, framing: PhotoFraming, dx: number, dy: number): PhotoFraming {
  const crop = getTripPhotoCrop(imageWidth, imageHeight, framing)
  const travelX = imageWidth - crop.width
  const travelY = imageHeight - crop.height
  return {
    ...framing,
    x: Math.max(0, Math.min(1, framing.x - (travelX > 0 ? dx * crop.width / travelX : 0))),
    y: Math.max(0, Math.min(1, framing.y - (travelY > 0 ? dy * crop.height / travelY : 0)))
  }
}

export async function prepareTripPhoto(file: File, framing?: PhotoFraming): Promise<File> {
  if (file.size > MAX_PHOTO_INPUT_BYTES) {
    throw new Error('Image is too large (max 25 MB).')
  }
  if (!framing && file.size <= MAX_UPLOAD_BYTES) return file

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

    const crop = framing ? getTripPhotoCrop(image.naturalWidth, image.naturalHeight, framing) : null
    const sourceWidth = crop ? crop.width : image.naturalWidth
    const sourceHeight = crop ? crop.height : image.naturalHeight
    const scale = Math.min(1, MAX_DIMENSION / Math.max(sourceWidth, sourceHeight))
    let width = Math.max(1, Math.round(sourceWidth * scale))
    let height = Math.max(1, Math.round(sourceHeight * scale))
    if (crop) {
      const units = Math.max(1, Math.floor(width / 16))
      width = units * 16
      height = units * 5
    }

    while (true) {
      canvas.width = width
      canvas.height = height
      // JPEG has no transparency; composite transparent images onto white.
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      if (crop) {
        context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
      } else {
        context.drawImage(image, 0, 0, width, height)
      }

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

      if (crop ? width === 16 : width === 1 && height === 1) {
        throw new Error('Could not reduce the photo to 2 MB. Please choose another image.')
      }
      if (crop) {
        const units = Math.max(1, Math.floor(width * 0.75 / 16))
        width = units * 16
        height = units * 5
      } else {
        width = Math.max(1, Math.floor(width * 0.75))
        height = Math.max(1, Math.floor(height * 0.75))
      }
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}
