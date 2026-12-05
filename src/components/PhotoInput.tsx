import { useEffect, useRef, useState } from 'react'
import { IconCamera, IconImage } from './icons'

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
 * Hands raw files to onFiles; the caller shrinks and uploads them.
 */
export function PhotoInput({ onFiles, compact = false }: { onFiles: (files: File[]) => void; compact?: boolean }) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const isTouch = useIsTouch()

  function take(list: FileList | null) {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith('image/') || f.type === '')
    if (files.length) onFiles(files)
  }

  return (
    <div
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
          onClick={() => cameraRef.current?.click()}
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
    </div>
  )
}
