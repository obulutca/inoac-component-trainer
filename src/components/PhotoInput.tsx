import { useEffect, useRef, useState } from 'react'
import { CameraCapture, cameraSupported } from './CameraCapture'
import { IconCamera, IconImage } from './icons'
import { PhotoCropper } from './PhotoCropper'

const touchQuery = typeof window !== 'undefined' ? window.matchMedia?.('(pointer: coarse)') : undefined

/** True on phones and tablets (finger is the main pointer). Follows changes, e.g. a tablet docked to a keyboard. */
function useIsTouch() {
  const [touch, setTouch] = useState(() => touchQuery?.matches ?? false)
  useEffect(() => {
    if (!touchQuery) return
    const update = () => setTouch(touchQuery.matches)
    update()
    touchQuery.addEventListener('change', update)
    return () => touchQuery.removeEventListener('change', update)
  }, [])
  return touch
}

/**
 * Camera + gallery buttons on phones, a drop zone and file picker on PCs.
 * "Take photo" opens the app's own camera (always 4:3, upright, with a centring guide). Photos from the
 * gallery, the PC or the phone's own camera go through the 4:3 cropper first.
 * Hands the finished files to onFiles in one go; the caller shrinks and uploads them.
 */
export function PhotoInput({ onFiles, compact = false, title }: { onFiles: (files: File[]) => void; compact?: boolean; title?: string }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [camera, setCamera] = useState(false)
  const [queue, setQueue] = useState<{ files: File[]; done: File[] } | null>(null)
  const shot = useRef<File[]>([])
  const isTouch = useIsTouch()

  function take(list: FileList | null) {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith('image/') || f.type === '')
    if (files.length) setQueue({ files, done: [] })
  }

  function next(result: File | null) {
    if (!queue) return
    const done = result ? [...queue.done, result] : queue.done
    const files = queue.files.slice(1)
    if (files.length) setQueue({ files, done })
    else {
      setQueue(null)
      if (done.length) onFiles(done)
    }
  }

  function openCamera() {
    if (camera) return
    if (cameraSupported()) {
      shot.current = []
      setCamera(true)
    } else cameraRef.current?.click()
  }

  function closeCamera() {
    setCamera(false)
    if (shot.current.length) onFiles(shot.current)
    shot.current = []
  }

  return (
    <div
      ref={rootRef}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        take(e.dataTransfer.files)
      }}
      className={`flex flex-wrap items-center gap-2 rounded-2xl border-2 border-dashed p-2 transition ${
        over ? 'border-sun-soft bg-sun/10' : 'border-line'
      }`}
    >
      {isTouch && (
        <button
          type="button"
          onClick={openCamera}
          className="flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-azure px-4 font-bold"
        >
          <IconCamera /> Take photo
        </button>
      )}
      <button
        type="button"
        onClick={() => galleryRef.current?.click()}
        className="flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-panel2 px-4 font-bold"
      >
        <IconImage /> {isTouch ? 'From gallery' : 'Choose photos'}
      </button>
      {!isTouch && !compact && <span className="px-2 text-sm text-mute">or drop photos here</span>}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          take(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          take(e.target.files)
          e.target.value = ''
        }}
      />
      {camera && (
        <CameraCapture
          closeOnUse
          anchor={rootRef.current}
          title={title ?? 'Take photo'}
          onPhoto={(f) => shot.current.push(f)}
          onClose={closeCamera}
          onFallback={() => {
            closeCamera()
            cameraRef.current?.click()
          }}
        />
      )}
      {queue && (
        <PhotoCropper
          key={`${queue.done.length}-${queue.files.length}`}
          file={queue.files[0]}
          title={queue.files.length + queue.done.length > 1 ? `Photo ${queue.done.length + 1} of ${queue.files.length + queue.done.length}` : 'Fit the photo'}
          onDone={(f) => next(f)}
          onSkip={() => next(queue.files[0])}
          onCancel={() => {
            setQueue(null)
            if (queue.done.length) onFiles(queue.done)
          }}
        />
      )}
    </div>
  )
}
