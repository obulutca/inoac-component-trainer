import { useEffect, useRef, useState } from 'react'
import { CameraCapture, cameraSupported } from './CameraCapture'
import { IconCheck } from './icons'
import { Button, ErrorBox } from './ui'
import { prepareImage } from '../lib/image'
import { codeHint, displayName } from '../lib/names'
import { uploadPhoto } from '../lib/photos'
import type { Item } from '../lib/types'

/**
 * Photos for many records in one go: the camera stays open and moves to the next record after each photo.
 * Photos upload in the background, one after another, while the next one is taken.
 */
export function PhotoRound({ items, onClose }: { items: Item[]; onClose: (saved: number) => void }) {
  const [index, setIndex] = useState(0)
  const [camera, setCamera] = useState(true)
  const [pending, setPending] = useState(0)
  const [saved, setSaved] = useState(0)
  const [failed, setFailed] = useState<{ target: Item; file: File }[]>([])
  const chain = useRef<Promise<void>>(Promise.resolve())
  const [noCamera, setNoCamera] = useState(false)
  const [toast, setToast] = useState('')
  const supported = cameraSupported()
  const item = items[index]

  function save(target: Item, file: File) {
    setPending((n) => n + 1)
    chain.current = chain.current.then(async () => {
      try {
        const img = await prepareImage(file)
        try {
          await uploadPhoto(target.id, img, 0)
        } finally {
          URL.revokeObjectURL(img.preview)
        }
        setSaved((n) => n + 1)
        setToast(`Saved · ${displayName(target)}`)
      } catch {
        setFailed((f) => [...f, { target, file }])
        setToast(`Not saved · ${displayName(target)}`)
      } finally {
        setPending((n) => n - 1)
      }
    })
  }

  function next(done: string) {
    if (index + 1 < items.length) {
      setToast(`${done} · Next: ${displayName(items[index + 1])}`)
      setIndex(index + 1)
    } else setCamera(false)
  }

  useEffect(() => {
    if (!supported) setCamera(false)
  }, [supported])

  const finished = !camera && pending === 0

  return (
    <>
      {camera && item && (
        <CameraCapture
          title={displayName(item)}
          subtitle={`${index + 1} of ${items.length}${codeHint(item) ? ` · ${codeHint(item)}` : ''}`}
          onPhoto={(file) => {
            save(item, file)
            next('Queued')
          }}
          action={{ label: 'Skip', onClick: () => next('Skipped') }}
          toast={toast}
          onClose={() => setCamera(false)}
          onFallback={() => {
            setNoCamera(true)
            setCamera(false)
          }}
        />
      )}
      {!camera && (
        <div role="dialog" aria-modal="true" aria-label="Photo round" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
          <div className="flex max-h-full w-full max-w-sm flex-col gap-3 overflow-y-auto rounded-3xl bg-panel p-5">
            {(!supported || noCamera) && (
              <ErrorBox>
                The camera could not start. Allow camera access for this site in the phone's settings and try again, or add photos one by one from each record.
              </ErrorBox>
            )}
            {pending > 0 ? (
              <>
                <h2 className="text-xl font-extrabold">Queued for upload…</h2>
                <p className="text-mute">
                  {pending} left. Keep this screen open.
                </p>
              </>
            ) : (
              <>
                <h2 className="flex items-center gap-2 text-xl font-extrabold">
                  {saved > 0 ? <><IconCheck /> Saved · {saved} {saved === 1 ? 'photo' : 'photos'}</> : 'No photos saved'}
                </h2>
                {failed.length > 0 && <ErrorBox>Not saved. Retry before you leave.</ErrorBox>}
                {failed.map(({ target, file }) => (
                  <div key={target.id} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{displayName(target)} {codeHint(target)}</span>
                    <Button variant="azure" onClick={() => {
                      setFailed((list) => list.filter((entry) => entry.target.id !== target.id))
                      save(target, file)
                    }}>Retry</Button>
                  </div>
                ))}
              </>
            )}
            <Button variant="primary" className="h-12" disabled={!finished} onClick={() => onClose(saved)}>
              Done
            </Button>
          </div>
        </div>
      )}
    </>
  )
}
