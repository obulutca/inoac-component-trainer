import { useEffect, useRef, useState, type JSX } from 'react'
import { IconPlus, IconX } from './icons'
import { Button, ErrorBox } from './ui'

type CameraCapabilities = MediaTrackCapabilities & { torch?: boolean; zoom?: MediaSettingsRange }
type CameraSettings = MediaTrackSettings & { torch?: boolean; zoom?: number }
type CameraConstraint = MediaTrackConstraintSet & { torch?: boolean; zoom?: number }
type CameraControls = { torch?: boolean; zoom?: { min: number; max: number; step: number; value: number } }

const bracket = 'absolute size-5 rounded-[3px] border-white/90 sm:size-7'

export function cameraSupported(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
}

function PhotoImage({ file, className, alt }: { file: File; className: string; alt: string }) {
  const imageRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const image = imageRef.current
    if (!image) return
    const url = URL.createObjectURL(file)
    image.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])

  return <img ref={imageRef} className={className} alt={alt} />
}

export function CameraCapture({ title = 'Camera', subtitle, onPhoto, onClose, onFallback, doneLabel = 'Done', action }: {
  title?: string
  subtitle?: string
  onPhoto: (file: File) => void
  onClose: () => void
  onFallback: () => void
  doneLabel?: string
  /** A button on the right of the shutter instead of Done, e.g. "Skip" in the photo round. */
  action?: { label: string; onClick: () => void }
}): JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const captureRevision = useRef(0)
  const controlRevision = useRef(0)
  const [status, setStatus] = useState<'starting' | 'live' | 'error'>('starting')
  const [controls, setControls] = useState<CameraControls>({})
  const [preview, setPreview] = useState<File | null>(null)
  const [accepted, setAccepted] = useState<{ file: File; count: number } | null>(null)
  const [capturing, setCapturing] = useState(false)
  const [captureError, setCaptureError] = useState(false)
  const [flashing, setFlashing] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    const video = videoRef.current
    if (!dialog || !video) return

    dialog.showModal()
    let closed = false
    let requestPending = false
    let retryWhenVisible = false
    let revision = 0

    function releaseStream() {
      revision += 1
      if (!video) return
      const stream = video.srcObject
      if (stream && stream instanceof MediaStream) {
        for (const track of stream.getTracks()) {
          track.onended = null
          track.stop()
        }
        video.srcObject = null
      }
    }

    function stop() {
      closed = true
      captureRevision.current += 1
      releaseStream()
    }

    function fail() {
      releaseStream()
      setControls({})
      setStatus('error')
    }

    async function start() {
      if (closed || document.hidden || requestPending || !video || video.srcObject) return
      if (!cameraSupported()) {
        fail()
        return
      }

      setStatus('starting')
      requestPending = true
      const requestRevision = revision
      const isCurrent = () => !closed && !document.hidden && revision === requestRevision
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        })
        if (!isCurrent()) {
          for (const track of stream.getTracks()) track.stop()
          return
        }

        video.srcObject = stream
        const track = stream.getVideoTracks()[0]
        if (!track || track.readyState === 'ended') {
          fail()
          return
        }
        track.onended = () => {
          if (isCurrent()) fail()
        }

        const capabilities: CameraCapabilities = track.getCapabilities?.() ?? {}
        const settings: CameraSettings = track.getSettings()
        const { min, max, step } = capabilities.zoom ?? {}
        setControls({
          torch: capabilities.torch ? (settings.torch ?? false) : undefined,
          zoom: typeof min === 'number' && typeof max === 'number' && max > min
            ? { min, max, step: step && step > 0 ? step : 0.1, value: settings.zoom ?? min }
            : undefined,
        })
        void video.play().catch(() => {
          if (isCurrent()) fail()
        })
      } catch {
        if (isCurrent()) fail()
      } finally {
        requestPending = false
        // A hidden page invalidates a pending request. Retry if it has since become visible.
        if (retryWhenVisible) {
          retryWhenVisible = false
          void start()
        }
      }
    }

    function onVisibilityChange() {
      if (closed) return
      if (document.hidden) {
        releaseStream()
        retryWhenVisible = requestPending
        setControls({})
        setStatus('starting')
      } else {
        void start()
      }
    }

    stopRef.current = stop
    document.addEventListener('visibilitychange', onVisibilityChange)
    // Let a discarded effect finish cleanup before requesting permission.
    queueMicrotask(() => void start())
    return () => {
      stop()
      stopRef.current = null
      document.removeEventListener('visibilitychange', onVisibilityChange)
      dialog.close()
    }
  }, [])

  useEffect(() => {
    if (!flashing) return
    const timer = window.setTimeout(() => setFlashing(false), 110)
    return () => window.clearTimeout(timer)
  }, [flashing])

  function exit(callback: () => void) {
    stopRef.current?.()
    callback()
  }

  async function applyControls(next: CameraControls) {
    const stream = videoRef.current?.srcObject
    if (!stream || !(stream instanceof MediaStream)) return
    const track = stream.getVideoTracks()[0]
    if (!track || track.readyState !== 'live') return

    const revision = ++controlRevision.current
    const advanced: CameraConstraint[] = []
    if (next.torch !== undefined) advanced.push({ torch: next.torch })
    if (next.zoom) advanced.push({ zoom: next.zoom.value })
    setControls(next)
    let applied = false
    try {
      await track.applyConstraints({ advanced })
      applied = true
    } catch {
      // Keep the controls in sync with the camera if it rejects a setting.
    }
    if (revision !== controlRevision.current || videoRef.current?.srcObject !== stream) return
    const settings: CameraSettings = track.getSettings()
    setControls({
      torch: next.torch === undefined ? undefined : settings.torch ?? (applied ? next.torch : controls.torch),
      zoom: next.zoom && { ...next.zoom, value: settings.zoom ?? (applied ? next.zoom.value : controls.zoom?.value ?? next.zoom.min) },
    })
  }

  async function capture() {
    const video = videoRef.current
    if (!video?.srcObject || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || capturing || preview) return

    const timestamp = Date.now()
    const revision = ++captureRevision.current
    setCaptureError(false)
    setCapturing(true)
    setFlashing(true)

    try {
      const { videoWidth, videoHeight } = video
      // Match the centered object-fit: cover crop in the viewfinder.
      const cropWidth = Math.min(videoWidth, videoHeight * 4 / 3)
      const cropHeight = cropWidth * 3 / 4
      const scale = Math.min(400, Math.floor(cropWidth / 4))
      if (scale < 1) throw new Error('Camera frame is too small')

      const canvas = document.createElement('canvas')
      canvas.width = scale * 4
      canvas.height = scale * 3
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas unavailable')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(video, (videoWidth - cropWidth) / 2, (videoHeight - cropHeight) / 2,
        cropWidth, cropHeight, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
      if (blob?.type !== 'image/jpeg') throw new Error('JPEG unavailable')
      if (revision === captureRevision.current) {
        setPreview(new File([blob], `photo-${timestamp}.jpg`, { type: 'image/jpeg' }))
      }
    } catch {
      if (revision === captureRevision.current) setCaptureError(true)
    } finally {
      if (revision === captureRevision.current) setCapturing(false)
    }
  }

  function acceptPhoto() {
    if (!preview) return
    setAccepted((previous) => ({ file: preview, count: (previous?.count ?? 0) + 1 }))
    setPreview(null)
    onPhoto(preview)
  }

  const { torch, zoom } = controls
  const showError = status === 'error' && !preview

  return (
    <dialog
      ref={dialogRef}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        exit(onClose)
      }}
      className="fixed inset-0 z-[60] m-0 h-full max-h-none w-full max-w-none flex-col overflow-auto bg-black pl-[max(12px,env(safe-area-inset-left))] pr-[max(12px,env(safe-area-inset-right))] text-ink open:flex"
    >
      <header className="pt-safe mx-auto grid w-full max-w-[900px] shrink-0 grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-center gap-1 pb-2">
        <button autoFocus type="button" aria-label="Close" onClick={() => exit(onClose)} className="grid size-11 cursor-pointer place-items-center rounded-full bg-white/15 hover:bg-white/25">
          <IconX />
        </button>
        <div className="min-w-0 text-center">
          <h2 className="truncate text-xl leading-tight font-bold sm:text-2xl">{title}</h2>
          {subtitle && <p className="truncate text-sm text-mute">{subtitle}</p>}
        </div>
        {status === 'live' && torch !== undefined && !preview && (
          <Button variant={torch ? 'azure' : 'ghost'} className="justify-self-end px-2" aria-pressed={torch} onClick={() => void applyControls({ ...controls, torch: !torch })}>
            Torch
          </Button>
        )}
      </header>

      <div className="grid min-h-0 flex-1 place-items-center [container-type:size]">
        <div className={`w-full max-w-[900px] ${showError ? 'hidden' : ''}`}>
          <div className="relative mx-auto aspect-[4/3] w-[min(100%,calc(max(0px,100cqh_-_3rem)*4/3))] overflow-hidden rounded-xl bg-white/10">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              aria-hidden="true"
              onPlaying={(event) => {
                if (!document.hidden && event.currentTarget.srcObject) setStatus('live')
              }}
              className="absolute inset-0 size-full object-cover object-center"
            />
            {preview ? (
              <PhotoImage file={preview} className="absolute inset-0 size-full bg-white object-cover" alt="Photo preview" />
            ) : status === 'live' ? (
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                <div className="absolute top-[15%] left-[19%] h-[70%] w-[62%] rounded-[50%] border border-dashed border-white/65 shadow-[0_0_0_100vmax_rgba(0,0,0,0.18)]" />
                <span className={`${bracket} top-3 left-3 border-t-2 border-l-2`} />
                <span className={`${bracket} top-3 right-3 border-t-2 border-r-2`} />
                <span className={`${bracket} right-3 bottom-3 border-r-2 border-b-2`} />
                <span className={`${bracket} bottom-3 left-3 border-b-2 border-l-2`} />
                <IconPlus size={15} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-white/80 drop-shadow" />
              </div>
            ) : (
              <p role="status" className="absolute inset-0 grid place-items-center text-center text-mute">Starting camera…</p>
            )}
            {flashing && <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-white/80" />}
          </div>
          <p aria-hidden={preview ? true : undefined} role={captureError ? 'alert' : undefined} className={`mt-2 min-h-10 text-center text-sm ${preview ? 'invisible' : ''} ${captureError ? 'text-rose' : 'text-mute'}`}>
            {captureError ? 'Could not take the photo. Try again.' : 'Put the part in the middle, on a plain background'}
          </p>
        </div>

        {showError && (
          <div className="mx-auto flex max-w-sm flex-col gap-3 text-center">
            <ErrorBox>The camera could not start. Allow camera access for this site, or use the phone's camera.</ErrorBox>
            <Button variant="azure" onClick={() => exit(onFallback)}>Use the phone's camera</Button>
            <Button variant="ghost" onClick={() => exit(onClose)}>Close</Button>
          </div>
        )}
      </div>

      <footer className={`pb-safe mx-auto w-full max-w-[900px] shrink-0 ${showError ? 'hidden' : ''}`}>
        {zoom && (
          <label className={`mx-auto flex max-w-80 items-center gap-3 px-3 ${preview ? 'invisible' : ''}`}>
            <span className="text-sm text-mute">Zoom</span>
            <input type="range" min={zoom.min} max={zoom.max} step={zoom.step} value={zoom.value}
              onChange={(event) => void applyControls({ ...controls, zoom: { ...zoom, value: event.currentTarget.valueAsNumber } })}
              className="h-11 min-w-0 flex-1 cursor-pointer accent-azure"
            />
          </label>
        )}
        {preview ? (
          <div className="flex h-[76px] items-center justify-center gap-3">
            <Button className="min-h-12" onClick={() => setPreview(null)}>Retake</Button>
            <Button variant="azure" className="min-h-12" onClick={acceptPhoto}>Use photo</Button>
          </div>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
            <div className="justify-self-start">
              {accepted && (
                <div className="relative">
                  <PhotoImage file={accepted.file} className="aspect-[4/3] w-14 rounded-md bg-white object-cover" alt="Last accepted photo" />
                  <span aria-label={`${accepted.count} photos accepted`} className="absolute -top-2 -right-2 grid h-6 min-w-6 place-items-center rounded-full bg-azure px-1 text-xs font-bold">{accepted.count}</span>
                </div>
              )}
            </div>
            <button type="button" aria-label="Take photo" disabled={status !== 'live' || capturing} onClick={() => void capture()}
              className="grid size-[76px] cursor-pointer place-items-center rounded-full border-4 border-white active:bg-white/25 disabled:cursor-not-allowed disabled:opacity-50">
              <span className="size-14 rounded-full bg-white" />
            </button>
            {action ? (
              <Button className="min-w-0 justify-self-end px-3" onClick={action.onClick}>{action.label}</Button>
            ) : (
              accepted && <Button className="min-w-0 justify-self-end px-2" onClick={() => exit(onClose)}>{doneLabel}</Button>
            )}
          </div>
        )}
      </footer>
    </dialog>
  )
}
