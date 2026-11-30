import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { getTripPhotoCrop, panTripPhoto, prepareTripPhoto } from '@/lib/tripPhoto'
import type { PhotoFraming } from '@/lib/tripPhoto'

interface TripPhotoCropDialogProps {
  file: File
  onSave: (photo: File) => Promise<void>
  onClose: () => void
}

const DEFAULT_FRAMING: PhotoFraming = { zoom: 1, x: 0.5, y: 0.5 }

export function TripPhotoCropDialog({ file, onSave, onClose }: TripPhotoCropDialogProps) {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [framing, setFraming] = useState(DEFAULT_FRAMING)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null)
  const zoomId = useId()
  const helpId = useId()

  useEffect(() => {
    const url = URL.createObjectURL(file)
    const photo = new Image()
    let active = true
    photo.onload = () => {
      if (!active) return
      if (!photo.naturalWidth || !photo.naturalHeight) {
        setError('Image has invalid dimensions. Please choose another photo.')
        return
      }
      setImage(photo)
    }
    photo.onerror = () => {
      if (active) setError('Could not read the image. Please choose another photo.')
    }
    photo.src = url
    return () => {
      active = false
      URL.revokeObjectURL(url)
    }
  }, [file])

  const crop = image ? getTripPhotoCrop(image.naturalWidth, image.naturalHeight, framing) : null

  const move = (dx: number, dy: number) => {
    if (!image || saving) return
    setFraming(current => panTripPhoto(image.naturalWidth, image.naturalHeight, current, dx, dy))
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const previous = drag.current
    if (!previous || previous.pointerId !== event.pointerId) return
    const bounds = event.currentTarget.getBoundingClientRect()
    move((event.clientX - previous.x) / bounds.width, (event.clientY - previous.y) / bounds.height)
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case 'ArrowLeft': move(-0.03, 0); break
      case 'ArrowRight': move(0.03, 0); break
      case 'ArrowUp': move(0, -0.03); break
      case 'ArrowDown': move(0, 0.03); break
      default: return
    }
    event.preventDefault()
  }

  const save = async () => {
    if (!image || saving) return
    setSaving(true)
    setError(null)
    try {
      const photo = await prepareTripPhoto(file, framing)
      await onSave(photo)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Failed to save photo.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Adjust trip photo</DialogTitle>
          <DialogDescription>
            Drag to position your photo and zoom to fit the wide 16:5 banner. Only the visible area will be saved.
          </DialogDescription>
        </DialogHeader>
        <div
          className="relative aspect-[16/5] overflow-hidden rounded-md bg-muted touch-none select-none cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-ring"
          role="group"
          aria-label="Photo crop preview"
          aria-describedby={helpId}
          aria-disabled={!image || saving}
          tabIndex={0}
          onKeyDown={handleKeyDown}
          onPointerDown={event => {
            if (!image || saving || !event.isPrimary || event.button !== 0) return
            event.currentTarget.focus()
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
          }}
          onPointerMove={handlePointerMove}
          onPointerUp={event => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId)
            }
          }}
          onLostPointerCapture={() => { drag.current = null }}
          onPointerCancel={() => { drag.current = null }}
        >
          {image && crop ? (
            <img
              src={image.src}
              alt="Trip photo crop preview"
              draggable={false}
              className="absolute max-w-none pointer-events-none"
              style={{
                width: `${image.naturalWidth / crop.width * 100}%`,
                height: `${image.naturalHeight / crop.height * 100}%`,
                left: `${-crop.x / crop.width * 100}%`,
                top: `${-crop.y / crop.height * 100}%`
              }}
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground" role="status">
              {error ? 'Preview unavailable' : 'Loading photo...'}
            </div>
          )}
          <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3" aria-hidden="true">
            {Array.from({ length: 9 }, (_, index) => <div key={index} className="border border-white/20" />)}
          </div>
        </div>
        <p id={helpId} className="text-sm text-muted-foreground">
          Drag with a mouse or finger, or focus the preview and use the arrow keys to pan.
        </p>
        <div className="flex items-center gap-3">
          <label htmlFor={zoomId} className="text-sm font-medium">Zoom</label>
          <input
            id={zoomId}
            type="range"
            min={1}
            max={4}
            step={0.01}
            value={framing.zoom}
            disabled={!image || saving}
            onChange={event => setFraming(current => ({ ...current, zoom: Number(event.target.value) }))}
            className="flex-1 min-w-0 accent-primary"
          />
          <span className="text-sm tabular-nums w-12 text-right">{framing.zoom.toFixed(1)}x</span>
        </div>
        <p className="text-xs text-muted-foreground">Saved as a still JPEG, up to 2 MB. Cropping cannot restore areas removed by an earlier save.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => setFraming(DEFAULT_FRAMING)} disabled={!image || saving}>Reset</Button>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} disabled={!image || saving}>{saving ? 'Saving...' : 'Save photo'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
