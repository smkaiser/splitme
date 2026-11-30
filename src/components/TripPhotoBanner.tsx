import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Camera, Crop, Trash } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { MAX_PHOTO_INPUT_BYTES } from '@/lib/tripPhoto'
import { getErrorMessage } from '@/lib/errors'
import { TripPhotoCropDialog } from '@/components/TripPhotoCropDialog'

export interface TripPhotoBannerProps {
  tripSlug: string
  photoUpdatedAt: string | null
  canEdit: boolean
  readOnly?: boolean
  onUpload: (file: File) => Promise<unknown>
  onRemove: () => Promise<unknown>
}

const ACCEPTED = 'image/jpeg,image/png,image/webp,image/gif'

export function TripPhotoBanner({
  tripSlug,
  photoUpdatedAt,
  canEdit,
  readOnly,
  onUpload,
  onRemove
}: TripPhotoBannerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)

  const photoUrl = photoUpdatedAt
    ? `/api/trips/${encodeURIComponent(tripSlug)}/photo?v=${encodeURIComponent(photoUpdatedAt)}`
    : null

  const triggerSelect = () => {
    if (readOnly) {
      toast.error('Trip is locked. Unlock to change the photo.')
      return
    }
    inputRef.current?.click()
  }

  const handleFile = (file: File) => {
    if (readOnly) {
      toast.error('Trip is locked. Unlock to change the photo.')
      return
    }
    if (!ACCEPTED.split(',').includes(file.type)) {
      toast.error('Please choose a JPEG, PNG, WebP, or GIF image.')
      return
    }
    if (file.size > MAX_PHOTO_INPUT_BYTES) {
      toast.error('Image is too large (max 25 MB).')
      return
    }
    setSelectedFile(file)
  }

  const handleUpload = async (file: File) => {
    if (readOnly) throw new Error('Trip is locked. Unlock to change the photo.')
    if (!canEdit) throw new Error('You no longer have permission to change the photo.')
    setBusy(true)
    try {
      await onUpload(file)
      setSelectedFile(null)
      toast.success('Trip photo updated')
    } finally {
      setBusy(false)
    }
  }

  const handleAdjust = async () => {
    if (!photoUrl) return
    if (readOnly) {
      toast.error('Trip is locked. Unlock to change the photo.')
      return
    }
    setBusy(true)
    try {
      const response = await fetch(photoUrl, { credentials: 'include' })
      if (!response.ok) throw new Error(await getErrorMessage(response))
      const blob = await response.blob()
      handleFile(new File([blob], 'trip-photo', { type: blob.type }))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load photo')
    } finally {
      setBusy(false)
    }
  }

  const handleRemove = async () => {
    if (readOnly) {
      toast.error('Trip is locked. Unlock to change the photo.')
      return
    }
    if (!confirm('Remove the trip photo?')) return
    setBusy(true)
    try {
      await onRemove()
      toast.success('Trip photo removed')
    } catch (e: any) {
      toast.error(e?.message || 'Failed to remove photo')
    } finally {
      setBusy(false)
    }
  }

  if (!photoUrl && !canEdit) return null

  return (
    <>
      <div className={photoUrl ? 'mb-6 relative' : 'mb-6 flex justify-end'}>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) handleFile(f)
          }}
        />
        {!photoUrl ? (
          <Button
            size="sm"
            variant="outline"
            className="gap-2"
            onClick={triggerSelect}
            disabled={busy}
          >
            <Camera className="w-4 h-4" />
            Add photo
          </Button>
        ) : (
          <>
            <div className="w-full aspect-[16/5] rounded-lg overflow-hidden bg-muted ring-1 ring-inset ring-border">
              <img
                src={photoUrl}
                alt="Trip banner"
                className="w-full h-full object-cover"
                loading="lazy"
              />
            </div>
            {canEdit && (
              <div className="absolute right-2 bottom-2 flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  className="gap-2"
                  onClick={() => void handleAdjust()}
                  disabled={busy}
                  title="Adjust photo"
                  aria-label="Adjust photo"
                >
                  <Crop className="w-4 h-4" />
                  <span className="hidden sm:inline">Adjust photo</span>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="gap-2"
                  onClick={triggerSelect}
                  disabled={busy}
                  title="Change photo"
                  aria-label="Change photo"
                >
                  <Camera className="w-4 h-4" />
                  <span className="hidden sm:inline">Change photo</span>
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={handleRemove}
                  disabled={busy}
                  title="Remove photo"
                  aria-label="Remove photo"
                >
                  <Trash className="w-4 h-4" />
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      {selectedFile && (
        <TripPhotoCropDialog file={selectedFile} onSave={handleUpload} onClose={() => setSelectedFile(null)} />
      )}
    </>
  )
}
