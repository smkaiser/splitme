import { File as NodeFile } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getTripPhotoCrop, panTripPhoto, prepareTripPhoto } from './tripPhoto'

const MB = 1024 * 1024

function photo(size: number, type = 'image/png') {
  return new File([new Uint8Array(size)], 'holiday.png', { type })
}

describe('prepareTripPhoto', () => {
  let canvas: { width: number; height: number; getContext: ReturnType<typeof vi.fn>; toBlob: HTMLCanvasElement['toBlob'] }
  let context: { fillStyle: string; fillRect: ReturnType<typeof vi.fn>; drawImage: ReturnType<typeof vi.fn> }
  let encode: ReturnType<typeof vi.fn<HTMLCanvasElement['toBlob']>>
  let image: { naturalWidth: number; naturalHeight: number; onload: () => void; onerror: () => void; src: string }

  beforeEach(() => {
    vi.stubGlobal('File', NodeFile)
    context = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() }
    encode = vi.fn<HTMLCanvasElement['toBlob']>((callback) => {
      callback(new Blob([new Uint8Array(MB)], { type: 'image/jpeg' }))
    })
    canvas = { width: 0, height: 0, getContext: vi.fn(() => context), toBlob: encode }
    vi.stubGlobal('document', { createElement: vi.fn(() => canvas) })
    image = {
      naturalWidth: 6000,
      naturalHeight: 4000,
      onload: () => {},
      onerror: () => {},
      set src(_url: string) { queueMicrotask(() => image.onload()) }
    }
    vi.stubGlobal('Image', vi.fn(function () { return image }))
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:photo')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('leaves photos at or below 2 MB unchanged, including animated GIFs', async () => {
    const file = photo(2 * MB, 'image/gif')
    expect(await prepareTripPhoto(file)).toBe(file)
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('accepts a 25 MB photo and resizes it proportionally before JPEG encoding', async () => {
    const result = await prepareTripPhoto(photo(25 * MB))
    expect(result.size).toBeLessThanOrEqual(2 * MB)
    expect(result.type).toBe('image/jpeg')
    expect(result.name).toBe('holiday.jpg')
    expect(canvas.width).toBe(2560)
    expect(canvas.height).toBe(1707)
    expect(context.fillStyle).toBe('#ffffff')
    expect(context.drawImage).toHaveBeenCalledWith(image, 0, 0, 2560, 1707)
    expect(encode).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.9)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo')
  })

  it('rejects photos over 25 MB before decoding', async () => {
    await expect(prepareTripPhoto(photo(25 * MB + 1))).rejects.toThrow('max 25 MB')
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('reduces quality until the result fits, allowing exactly 2 MB', async () => {
    encode.mockImplementationOnce(callback => callback(new Blob([new Uint8Array(3 * MB)])))
    encode.mockImplementationOnce(callback => callback(new Blob([new Uint8Array(2 * MB)], { type: 'image/jpeg' })))
    const result = await prepareTripPhoto(photo(3 * MB))
    expect(result.size).toBe(2 * MB)
    expect(encode).toHaveBeenCalledTimes(2)
    expect(encode).toHaveBeenLastCalledWith(expect.any(Function), 'image/jpeg', 0.75)
  })

  it('shrinks dimensions again if quality changes are not enough', async () => {
    for (let i = 0; i < 3; i++) {
      encode.mockImplementationOnce(callback => callback(new Blob([new Uint8Array(3 * MB)])))
    }
    await prepareTripPhoto(photo(3 * MB))
    expect(canvas.width).toBe(1920)
    expect(canvas.height).toBe(1280)
    expect(encode).toHaveBeenCalledTimes(4)
  })

  it('does not upscale a smaller image with a large file size', async () => {
    const result = prepareTripPhoto(photo(3 * MB))
    image.naturalWidth = 800
    image.naturalHeight = 1200
    await result
    expect(canvas.width).toBe(800)
    expect(canvas.height).toBe(1200)
  })

  it('reports decode failures and releases the object URL', async () => {
    const result = prepareTripPhoto(photo(3 * MB))
    image.onload = () => image.onerror()
    await expect(result).rejects.toThrow('Could not read the image')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo')
    expect(encode).not.toHaveBeenCalled()
  })

  it('reports encoder failures rather than uploading the original', async () => {
    encode.mockImplementationOnce(callback => callback(null))
    await expect(prepareTripPhoto(photo(3 * MB))).rejects.toThrow('Could not compress the photo')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo')
  })

  it('fails explicitly if no output can meet the size limit', async () => {
    const oversized = new Blob([new Uint8Array(2 * MB + 1)])
    encode.mockImplementation(callback => callback(oversized))
    const result = prepareTripPhoto(photo(3 * MB))
    image.naturalWidth = 1
    image.naturalHeight = 1
    await expect(result).rejects.toThrow('Could not reduce the photo to 2 MB')
    expect(encode).toHaveBeenCalledTimes(3)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo')
  })

  it('crops even small files to the selected source rectangle before encoding', async () => {
    const result = await prepareTripPhoto(photo(MB), { zoom: 2, x: 1, y: 0 })
    expect(context.drawImage).toHaveBeenCalledWith(image, 3000, 0, 3000, 937.5, 0, 0, 2560, 800)
    expect(result.type).toBe('image/jpeg')
    expect(result.size).toBeLessThanOrEqual(2 * MB)
  })

  it('preserves the exact 16:5 crop ratio when output dimensions must shrink repeatedly', async () => {
    const oversized = new Blob([new Uint8Array(2 * MB + 1)])
    for (let i = 0; i < 12; i++) {
      encode.mockImplementationOnce(callback => {
        expect(canvas.width / canvas.height).toBe(16 / 5)
        callback(oversized)
      })
    }
    await prepareTripPhoto(photo(MB), { zoom: 1, x: 0.5, y: 0.5 })
    expect(canvas.width / canvas.height).toBe(16 / 5)
    expect(encode).toHaveBeenCalledTimes(13)
  })
})

describe('trip photo framing', () => {
  it('centers a portrait photo in a wide frame', () => {
    expect(getTripPhotoCrop(1000, 2000, { zoom: 1, x: 0.5, y: 0.5 })).toEqual({
      x: 0, y: 843.75, width: 1000, height: 312.5
    })
  })

  it('zooms and pans a panorama without exposing empty edges', () => {
    expect(getTripPhotoCrop(8000, 1000, { zoom: 2, x: 1, y: 1 })).toEqual({
      x: 6400, y: 500, width: 1600, height: 500
    })
  })

  it('moves with a drag and clamps at image boundaries', () => {
    expect(panTripPhoto(3200, 1000, { zoom: 2, x: 0.5, y: 0.5 }, 0.1, -0.2)).toEqual({
      zoom: 2, x: 0.4, y: 0.7
    })
    expect(panTripPhoto(3200, 1000, { zoom: 2, x: 0.5, y: 0.5 }, 10, -10)).toEqual({
      zoom: 2, x: 0, y: 1
    })
  })

  it('does not move along an axis already fully visible', () => {
    expect(panTripPhoto(1000, 2000, { zoom: 1, x: 0.5, y: 0.5 }, 1, 0).x).toBe(0.5)
  })

  it('rejects invalid framing rather than producing an empty or out-of-bounds crop', () => {
    expect(() => getTripPhotoCrop(0, 2000, { zoom: 1, x: 0.5, y: 0.5 })).toThrow('Invalid photo crop')
    expect(() => getTripPhotoCrop(1000, 2000, { zoom: 0.5, x: 0.5, y: 0.5 })).toThrow('Invalid photo crop')
    expect(() => getTripPhotoCrop(1000, 2000, { zoom: 1, x: -1, y: 0.5 })).toThrow('Invalid photo crop')
  })
})
