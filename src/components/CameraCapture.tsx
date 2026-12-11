import { useEffect, useRef, useState, type JSX, type PointerEvent } from 'react'
import { IconPlus, IconX } from './icons'
import { Button, ErrorBox } from './ui'

type CameraCapabilities = MediaTrackCapabilities & { torch?: boolean; zoom?: MediaSettingsRange }
type CameraSettings = MediaTrackSettings & { torch?: boolean; zoom?: number }
type CameraConstraint = MediaTrackConstraintSet & { torch?: boolean; zoom?: number }
type CameraConstraints = CameraConstraint & { advanced?: CameraConstraint[] }
type ZoomRange = { mode: 'hardware' | 'digital'; min: number; max: number; step?: number }
type CameraValues = { zoom: number; torch?: boolean }
type CameraControls = ZoomRange & CameraValues

const deviceKey = 'camera-device-id'
const cameraSize = { width: { ideal: 1920 }, height: { ideal: 1440 } }
const virtualLens = /triple|dual wide/i
const digitalRange: ZoomRange = { mode: 'digital', min: 1, max: 4 }
const bracket = 'absolute size-[22px] rounded-[2px] border-sun'
const roundButton = 'grid size-11 cursor-pointer place-items-center rounded-full bg-black/40 backdrop-blur'
const actionButton = 'h-11 min-w-0 cursor-pointer truncate rounded-full bg-white/15 px-4 font-bold'
const reviewButton = 'h-14 cursor-pointer rounded-2xl px-4 text-lg font-bold'

export function cameraSupported(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
}

function savedDevice(): string | null {
  try {
    return localStorage.getItem(deviceKey)
  } catch {
    return null
  }
}

function rememberDevice(id: string | null) {
  try {
    if (id) localStorage.setItem(deviceKey, id)
    else localStorage.removeItem(deviceKey)
  } catch {
    // The camera still works if storage is blocked.
  }
}

function stopStream(stream: MediaStream | null) {
  for (const track of stream?.getTracks() ?? []) {
    track.onended = null
    track.stop()
  }
}

function clampZoom(zoom: number, range: ZoomRange): number {
  return Math.min(range.max, Math.max(range.min, zoom))
}

function zoomText(zoom: number): string {
  return `${Number(zoom.toFixed(2))}×`
}

function zoomMatches(actual: number | undefined, wanted: number): boolean {
  return actual !== undefined && Math.abs(actual - wanted) <= 0.05
}

async function applyHardwareControls(track: MediaStreamTrack, zoom: number, torch: boolean | undefined, isCurrent: () => boolean) {
  const light = torch === undefined ? {} : { torch }
  let applied = await applyCameraConstraints(track, { advanced: [{ zoom, ...light }] })
  if (!isCurrent()) return null
  let settings: CameraSettings = track.getSettings()
  if (!zoomMatches(settings.zoom, zoom)) {
    applied = await applyCameraConstraints(track, { zoom, advanced: torch === undefined ? [] : [light] }) || applied
    if (!isCurrent()) return null
    settings = track.getSettings()
  }
  return { settings, applied }
}

async function applyCameraConstraints(track: MediaStreamTrack, constraints: CameraConstraints) {
  try {
    await track.applyConstraints(constraints)
    return true
  } catch {
    return false
  }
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

function ZoomPicker({ controls, onZoom }: { controls: CameraControls; onZoom: (zoom: number) => void }) {
  const [open, setOpen] = useState(false)
  const hideTimer = useRef<number>(0)
  const holdTimer = useRef<number>(0)
  const held = useRef(false)
  const dragging = useRef(false)
  const levels = (controls.mode === 'hardware' ? [0.5, 1, 2, 4] : [1, 2, 3])
    .filter((zoom) => zoom >= controls.min && zoom <= controls.max)
  if (!levels.length) levels.push(controls.min)
  // The slider is logarithmic like the phone's own camera, so .5 – 1 – 2 – 4 are evenly spaced.
  const span = Math.log(controls.max / controls.min) || 1
  const toSlider = (zoom: number) => (1000 * Math.log(zoom / controls.min)) / span
  const fromSlider = (value: number) => controls.min * Math.exp((value / 1000) * span)
  const active = levels.reduce((closest, level) =>
    Math.abs(controls.zoom - level) < Math.abs(controls.zoom - closest) ? level : closest)

  useEffect(() => () => {
    window.clearTimeout(hideTimer.current)
    window.clearTimeout(holdTimer.current)
  }, [])

  useEffect(() => {
    if (!open) return
    function endDrag() {
      if (!dragging.current) return
      dragging.current = false
      window.clearTimeout(hideTimer.current)
      hideTimer.current = window.setTimeout(() => setOpen(false), 2500)
    }
    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', endDrag)
    return () => {
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
    }
  }, [open])

  function scheduleHide() {
    window.clearTimeout(hideTimer.current)
    if (!dragging.current) hideTimer.current = window.setTimeout(() => setOpen(false), 2500)
  }

  function showSlider() {
    setOpen(true)
    scheduleHide()
  }

  function stopHold() {
    window.clearTimeout(holdTimer.current)
    if (held.current) scheduleHide()
  }

  function finishDrag() {
    dragging.current = false
    scheduleHide()
  }

  return (
    <div className="camera-zoom relative z-10 flex justify-center" role="group" aria-label="Zoom controls">
      {open && (
        <div className="camera-zoom-slider absolute bottom-full left-1/2 mb-1 w-[min(260px,85vw)] -translate-x-1/2 rounded-full bg-black/60 px-4 backdrop-blur">
          <div className="relative flex h-11 items-center">
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-2 bottom-2">
              {levels.map((level) => (
                <span key={level} className="absolute h-1 w-px -translate-x-1/2 bg-white/60"
                  style={{ left: `${toSlider(level) / 10}%` }} />
              ))}
            </div>
            <input type="range" aria-label="Zoom" aria-valuetext={zoomText(controls.zoom)}
              min={0} max={1000} step="any" value={toSlider(controls.zoom)}
              onPointerDown={() => {
                dragging.current = true
                window.clearTimeout(hideTimer.current)
              }}
              onPointerUp={finishDrag} onPointerCancel={finishDrag} onLostPointerCapture={finishDrag} onBlur={finishDrag}
              onChange={(event) => {
                const zoom = fromSlider(event.currentTarget.valueAsNumber)
                onZoom(levels.find((level) => Math.abs(Math.log(level / zoom)) < 0.04) ?? zoom)
                scheduleHide()
              }}
              className="h-11 w-full cursor-pointer touch-none accent-sun" />
          </div>
        </div>
      )}
      {levels.map((level) => (
        <button key={level} type="button" aria-label={`Zoom ${zoomText(level)}`} aria-pressed={level === active}
          aria-expanded={level === active && open}
          className="camera-zoom-level grid size-11 cursor-pointer touch-manipulation select-none place-items-center rounded-full [-webkit-touch-callout:none]"
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            held.current = false
            stopHold()
            holdTimer.current = window.setTimeout(() => {
              held.current = true
              setOpen(true)
              window.clearTimeout(hideTimer.current)
            }, 450)
          }}
          onPointerUp={stopHold} onPointerLeave={stopHold} onPointerCancel={stopHold}
          onClick={(event) => {
            if (held.current && event.detail !== 0) {
              held.current = false
              scheduleHide()
              return
            }
            if (level === active) showSlider()
            else {
              onZoom(level)
              if (open) scheduleHide()
            }
          }}
        >
          <span className={`grid size-10 place-items-center rounded-full bg-black/45 text-sm font-bold tracking-tight backdrop-blur ${level === active ? 'text-sun-soft' : 'text-white'}`}>
            {level === active ? zoomText(controls.zoom) : String(level).replace(/^0\./, '.')}
          </span>
        </button>
      ))}
    </div>
  )
}

export function CameraCapture({ title = 'Camera', subtitle, onPhoto, onClose, onFallback, doneLabel = 'Done', action, toast }: {
  title?: string
  subtitle?: string
  onPhoto: (file: File) => void
  onClose: () => void
  onFallback: () => void
  doneLabel?: string
  action?: { label: string; onClick: () => void }
  toast?: string
}): JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const backgroundRef = useRef<HTMLVideoElement>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const changeControls = useRef<((values: Partial<CameraValues>) => void) | null>(null)
  const captureRevision = useRef(0)
  const capturePending = useRef(false)
  const [status, setStatus] = useState<'starting' | 'live' | 'error'>('starting')
  const [controls, setControls] = useState<CameraControls | null>(null)
  const [preview, setPreview] = useState<File | null>(null)
  const [accepted, setAccepted] = useState<{ file: File; count: number } | null>(null)
  const [capturing, setCapturing] = useState(false)
  const [captureError, setCaptureError] = useState(false)
  const [flashing, setFlashing] = useState(false)
  const [hintVisible, setHintVisible] = useState(true)
  const [zoomVisible, setZoomVisible] = useState(false)
  const zoomNoticeTimer = useRef(0)
  const pinch = useRef({
    pointers: new Map<number, { x: number; y: number }>(),
    start: null as { distance: number; zoom: number } | null,
    frame: 0,
    target: 1,
    value: 1,
  })

  useEffect(() => {
    const dialog = dialogRef.current
    const video = videoRef.current
    const background = backgroundRef.current
    if (!dialog || !video || !background) return

    dialog.showModal()
    let closed = false
    let requestPending = false
    let retryWhenVisible = false
    let revision = 0
    let stream: MediaStream | null = null
    let hardwareZoomFailed = false

    function releaseStream() {
      revision += 1
      captureRevision.current += 1
      capturePending.current = false
      changeControls.current = null
      stopStream(stream)
      stream = null
      if (video) video.srcObject = null
      if (background) background.srcObject = null
    }

    function stop() {
      closed = true
      releaseStream()
    }

    function resetLiveState() {
      setControls(null)
      setCapturing(false)
      setFlashing(false)
    }

    function fail() {
      releaseStream()
      resetLiveState()
      setStatus('error')
    }

    function prepareControls(track: MediaStreamTrack, uiBase: number, isCurrent: () => boolean) {
      const capabilities: CameraCapabilities = track.getCapabilities?.() ?? {}
      const settings: CameraSettings = track.getSettings()
      const native = capabilities.zoom
      const range: ZoomRange = !hardwareZoomFailed && native && native.min !== undefined && native.max !== undefined && native.max > native.min
        ? { mode: 'hardware', min: native.min / uiBase, max: Math.min(native.max / uiBase, 10), step: native.step && native.step / uiBase }
        : digitalRange
      const setBaseZoom = range.mode === 'hardware' && uiBase === 2
      const torch = capabilities.torch ? settings.torch ?? false : undefined
      const initialZoom = range.mode === 'hardware' && !setBaseZoom ? (settings.zoom ?? uiBase) / uiBase : 1
      let wanted: CameraControls = { ...range, zoom: clampZoom(initialZoom, range), torch }
      let lastZoom = setBaseZoom ? undefined : wanted.zoom
      let lastTorch = torch
      let applying = false

      async function flush() {
        if (applying) return
        applying = true
        try {
          while (isCurrent()) {
            const request = wanted
            let result: { settings: CameraSettings; applied: boolean } | null
            if (request.mode === 'hardware') {
              if (request.zoom === lastZoom && request.torch === lastTorch) break
              result = await applyHardwareControls(track, request.zoom * uiBase, request.torch, isCurrent)
              if (!result || !isCurrent()) return
              if (!zoomMatches(result.settings.zoom, request.zoom * uiBase)) {
                hardwareZoomFailed = true
                const cameraZoom = (result.settings.zoom || uiBase) / uiBase
                const zoom = setBaseZoom && lastZoom === undefined ? 1 : clampZoom(wanted.zoom / cameraZoom, digitalRange)
                wanted = { ...digitalRange, zoom, torch: wanted.torch }
              }
              lastZoom = request.zoom
            } else {
              if (request.torch === undefined || request.torch === lastTorch) break
              const applied = await applyCameraConstraints(track, { advanced: [{ torch: request.torch }] })
              if (!isCurrent()) return
              result = { settings: track.getSettings(), applied }
            }
            if (request.torch !== undefined) {
              lastTorch = result.settings.torch ?? (result.applied ? request.torch : lastTorch)
              if (wanted.torch === request.torch) wanted = { ...wanted, torch: lastTorch }
            }
            setControls(wanted)
          }
        } finally {
          applying = false
        }
      }

      changeControls.current = (values) => {
        if (!isCurrent()) return
        let zoom = values.zoom ?? wanted.zoom
        if (values.zoom !== undefined && zoom !== 1 && wanted.step && wanted.step > 0 && zoom > wanted.min && zoom < wanted.max) {
          zoom = wanted.min + Math.round((zoom - wanted.min) / wanted.step) * wanted.step
          zoom = Number(zoom.toFixed(6))
        }
        wanted = { ...wanted, ...values, zoom: clampZoom(zoom, wanted) }
        setControls(wanted)
        void flush()
      }
      setControls(wanted)
      return flush()
    }

    async function start() {
      if (closed || document.hidden || requestPending || stream || !video || !background) return
      if (!cameraSupported()) {
        fail()
        return
      }

      setStatus('starting')
      requestPending = true
      const requestRevision = revision
      const isCurrent = () => !closed && !document.hidden && revision === requestRevision
      const devices = navigator.mediaDevices

      async function open(deviceId?: string) {
        const selection = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }
        const next = await devices.getUserMedia({ audio: false, video: { ...selection, ...cameraSize } })
        const track = next.getVideoTracks()[0]
        if (!isCurrent() || !track || track.readyState === 'ended') {
          stopStream(next)
          if (!isCurrent()) return null
          throw new Error('Camera track unavailable')
        }
        stream = next
        return track
      }

      try {
        let track: MediaStreamTrack | null = null
        let selectedId = savedDevice() ?? undefined
        if (selectedId) {
          try {
            track = await open(selectedId)
          } catch {
            if (!isCurrent()) return
            rememberDevice(null)
            selectedId = undefined
          }
        }
        if (!isCurrent()) return

        if (!track) track = await open()
        if (!isCurrent() || !track) return
        const cameras = (await devices.enumerateDevices().catch(() => [])).filter((device) => device.kind === 'videoinput')
        if (!isCurrent()) return

        let listedLabel = ''
        if (!selectedId) {
          const backCameras = cameras.filter((device) => device.deviceId && !/front/i.test(device.label))
          const preferred = [/triple/i, /dual wide/i, /dual/i]
            .map((pattern) => backCameras.find((device) => pattern.test(device.label)))
            .find((device) => device !== undefined)
          if (preferred && preferred.deviceId !== track.getSettings().deviceId) {
            stopStream(stream)
            stream = null
            try {
              track = await open(preferred.deviceId)
              selectedId = preferred.deviceId
              listedLabel = preferred.label
            } catch {
              if (!isCurrent()) return
              track = await open()
            }
          }
        }

        if (!isCurrent() || !stream || !track || track.readyState === 'ended') {
          if (isCurrent()) fail()
          return
        }
        track.onended = () => {
          if (isCurrent()) fail()
        }
        const runningId = track.getSettings().deviceId || selectedId
        listedLabel = cameras.find((device) => device.deviceId === runningId)?.label || listedLabel
        const uiBase = virtualLens.test(track.label) || virtualLens.test(listedLabel) ? 2 : 1
        video.srcObject = stream
        background.srcObject = stream
        void background.play().catch(() => {
          // The viewfinder can still play if the decorative background cannot.
        })
        await Promise.all([video.play(), prepareControls(track, uiBase, isCurrent)])
        if (isCurrent()) {
          rememberDevice(runningId || null)
          setStatus('live')
        }
      } catch {
        if (isCurrent()) fail()
      } finally {
        requestPending = false
        // A hidden page invalidates a pending request. Retry once it is visible.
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
        resetLiveState()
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

  useEffect(() => {
    if (status !== 'live' || !hintVisible) return
    const timer = window.setTimeout(() => setHintVisible(false), 4000)
    return () => window.clearTimeout(timer)
  }, [status, hintVisible])

  const interactive = status === 'live' && !preview

  useEffect(() => {
    const gesture = pinch.current
    return () => {
      window.clearTimeout(zoomNoticeTimer.current)
      window.cancelAnimationFrame(gesture.frame)
      gesture.frame = 0
      gesture.start = null
      gesture.pointers.clear()
    }
  }, [interactive])

  useEffect(() => {
    if (!interactive) setZoomVisible(false)
  }, [interactive])

  function exit(callback: () => void) {
    stopRef.current?.()
    dialogRef.current?.close()
    callback()
  }

  function showZoomNotice() {
    setZoomVisible(true)
    window.clearTimeout(zoomNoticeTimer.current)
    zoomNoticeTimer.current = window.setTimeout(() => setZoomVisible(false), 900)
  }

  function setZoom(zoom: number) {
    changeControls.current?.({ zoom })
    showZoomNotice()
  }

  function pointerDistance() {
    const [first, second] = pinch.current.pointers.values()
    return first && second ? Math.hypot(first.x - second.x, first.y - second.y) : 0
  }

  function startPinch(event: PointerEvent<HTMLDivElement>) {
    const gesture = pinch.current
    if (!interactive || !controls || event.pointerType !== 'touch' || gesture.pointers.size >= 2) return
    event.currentTarget.setPointerCapture(event.pointerId)
    gesture.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const distance = pointerDistance()
    if (distance > 0) {
      window.cancelAnimationFrame(gesture.frame)
      gesture.frame = 0
      gesture.start = { distance, zoom: controls.zoom }
      gesture.target = controls.zoom
      gesture.value = controls.zoom
      showZoomNotice()
    }
  }

  function movePinch(event: PointerEvent<HTMLDivElement>) {
    const gesture = pinch.current
    if (!gesture.pointers.has(event.pointerId)) return
    gesture.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (!controls || !gesture.start) return
    gesture.target = clampZoom(gesture.start.zoom * pointerDistance() / gesture.start.distance, controls)
    if (!gesture.frame) gesture.frame = window.requestAnimationFrame(smoothPinch)
  }

  function smoothPinch() {
    const gesture = pinch.current
    const difference = gesture.target - gesture.value
    const settled = Math.abs(difference) < 0.015
    gesture.value = settled ? gesture.target : gesture.value + difference * 0.45
    gesture.frame = settled ? 0 : window.requestAnimationFrame(smoothPinch)
    setZoom(gesture.value)
  }

  function endPinch(event: PointerEvent<HTMLDivElement>) {
    const gesture = pinch.current
    if (gesture.pointers.delete(event.pointerId)) gesture.start = null
  }

  const digitalZoom = controls?.mode === 'digital' ? controls.zoom : 1

  async function capture() {
    const video = videoRef.current
    if (!interactive || !video?.srcObject || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || capturePending.current) return

    const timestamp = Date.now()
    const revision = ++captureRevision.current
    capturePending.current = true
    setCaptureError(false)
    setCapturing(true)
    setFlashing(true)

    try {
      const { videoWidth, videoHeight } = video
      // Object-cover makes the centered 4:3 crop. CSS scales that same crop for digital zoom.
      const cropWidth = Math.min(videoWidth, videoHeight * 4 / 3) / digitalZoom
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
      if (revision === captureRevision.current) {
        capturePending.current = false
        setCapturing(false)
      }
    }
  }

  function acceptPhoto() {
    if (!preview) return
    setAccepted((previous) => ({ file: preview, count: (previous?.count ?? 0) + 1 }))
    setPreview(null)
    onPhoto(preview)
  }

  const showError = status === 'error' && !preview
  const torch = interactive ? controls?.torch : undefined

  return (
    <dialog ref={dialogRef} aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        exit(onClose)
      }}
      className="fixed inset-0 z-[60] m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-black text-ink"
    >
      <style>{cameraLayout}</style>
      <video ref={backgroundRef} autoPlay playsInline muted aria-hidden="true"
        className={`pointer-events-none absolute inset-0 size-full scale-105 object-cover blur-xl brightness-50 ${status === 'live' ? '' : 'invisible'}`} />
      <div className="camera-layout relative h-full" data-error={showError}>
        <header className="camera-header pt-safe z-10 bg-linear-to-b from-black/70 to-transparent pb-2">
          <div className="mx-auto grid w-full max-w-[900px] grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 px-3">
            <button autoFocus type="button" aria-label="Close" onClick={() => exit(onClose)} className={roundButton}>
              <IconX />
            </button>
            <div className="min-w-0 text-center">
              <h2 className="truncate text-[17px] leading-tight font-bold">{title}</h2>
              {subtitle && <p className="truncate text-[13px] text-white/70">{subtitle}</p>}
            </div>
            {torch !== undefined && (
              <button type="button" aria-label="Torch" aria-pressed={torch}
                className={`${roundButton} ${torch ? 'text-sun-soft' : ''}`}
                onClick={() => changeControls.current?.({ torch: !torch })}>
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill={torch ? 'currentColor' : 'none'}
                  stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                  <path d="M13 2 4 14h7l-1 8 10-12h-7l1-8Z" />
                </svg>
              </button>
            )}
          </div>
        </header>

        <div className="camera-view grid min-h-0 min-w-0 place-items-center [container-type:size]">
          <div hidden={showError} className="camera-frame relative aspect-[4/3]">
            <div className="absolute inset-0 touch-none overflow-hidden bg-black shadow-[0_0_0_200vmax_rgba(0,0,0,.55)]"
              onPointerDown={startPinch} onPointerMove={movePinch} onPointerUp={endPinch}
              onPointerCancel={endPinch} onLostPointerCapture={endPinch}>
              <video ref={videoRef} autoPlay playsInline muted aria-hidden="true"
                className="pointer-events-none absolute inset-0 size-full origin-center object-cover"
                style={{ transform: `scale(${digitalZoom})` }} />
              {preview ? (
                <PhotoImage file={preview} className="absolute inset-0 size-full bg-white object-cover" alt="Photo preview" />
              ) : status === 'live' ? (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                  <div className="absolute inset-[15%_19%] rounded-[50%] border border-dashed border-white/35" />
                  <span className={`${bracket} top-2 left-2 border-t-[3px] border-l-[3px]`} />
                  <span className={`${bracket} top-2 right-2 border-t-[3px] border-r-[3px]`} />
                  <span className={`${bracket} right-2 bottom-2 border-r-[3px] border-b-[3px]`} />
                  <span className={`${bracket} bottom-2 left-2 border-b-[3px] border-l-[3px]`} />
                  <IconPlus size={12} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-white/65" />
                </div>
              ) : (
                <p role="status" className="absolute inset-0 grid place-items-center bg-neutral-950 text-center text-mute">Starting camera…</p>
              )}
              <div className="camera-notices pointer-events-none absolute inset-x-2 top-3 flex flex-col items-center gap-1">
                <div role="status">
                  {toast && <p key={toast} className="camera-toast rounded-full bg-black/70 px-3 py-1.5 text-center text-sm text-white">{toast}</p>}
                </div>
                {interactive && zoomVisible && controls && (
                  <output aria-hidden="true" className="rounded-full bg-black/60 px-3 py-1 text-sm font-bold text-sun-soft backdrop-blur">
                    {zoomText(controls.zoom)}
                  </output>
                )}
              </div>
              {flashing && <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-white/85" />}
            </div>
            {interactive && (
              <p role={captureError ? 'alert' : undefined}
                className={`absolute inset-x-0 top-full mt-1.5 text-center text-sm transition-opacity duration-500 motion-reduce:transition-none ${captureError ? 'text-rose' : hintVisible ? 'text-white/80' : 'opacity-0'}`}>
                {captureError ? 'Could not take the photo. Try again.' : 'Fill the frame with the part · plain background'}
              </p>
            )}
          </div>
          {showError && (
            <div className="camera-error mx-4 flex max-w-sm flex-col gap-3 text-center">
              <ErrorBox>The camera could not start. Allow camera access for this site, or use the phone's camera.</ErrorBox>
              <Button variant="azure" aria-label="Use the phone's camera" onClick={() => exit(onFallback)}>Use the phone's camera</Button>
              <Button variant="ghost" aria-label="Close" onClick={() => exit(onClose)}>Close</Button>
            </div>
          )}
        </div>

        {!showError && (
          <footer className="camera-footer pb-safe z-10 bg-black/70">
            {interactive && controls && <ZoomPicker controls={controls} onZoom={setZoom} />}
            {preview ? (
              <div className="camera-review mx-auto grid w-full max-w-sm grid-cols-2 items-center gap-3 px-3">
                <button type="button" aria-label="Retake photo" className={`${reviewButton} bg-white/15`}
                  onClick={() => setPreview(null)}>Retake</button>
                <button type="button" aria-label="Use photo" className={`${reviewButton} bg-jade`}
                  onClick={acceptPhoto}>Use photo</button>
              </div>
            ) : (
              <div className="camera-shutter-row mx-auto grid w-full max-w-[900px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-4">
                <div className="camera-thumbnail justify-self-start">
                  {accepted && (
                    <div className="relative">
                      <PhotoImage file={accepted.file} className="aspect-[4/3] w-[52px] rounded-xl bg-white object-cover ring-2 ring-white" alt="Last accepted photo" />
                      <span aria-label={`${accepted.count} photos accepted`} className="absolute -top-2 -right-2 grid h-5 min-w-5 place-items-center rounded-full bg-azure px-1 text-xs font-bold">
                        {accepted.count}
                      </span>
                    </div>
                  )}
                </div>
                <button type="button" aria-label="Take photo" disabled={status !== 'live' || capturing} onClick={() => void capture()}
                  className="camera-shutter group grid size-[76px] cursor-pointer place-items-center rounded-full border-4 border-white disabled:cursor-not-allowed disabled:opacity-50">
                  <span className="size-[60px] rounded-full bg-white transition-transform group-active:scale-90 motion-reduce:transition-none" />
                </button>
                <div className="camera-action min-w-0 justify-self-end">
                  {action ? (
                    <button type="button" aria-label={action.label} className={`max-w-full ${actionButton}`} onClick={action.onClick}>{action.label}</button>
                  ) : accepted && (
                    <button type="button" aria-label={doneLabel} className={`max-w-full ${actionButton}`} onClick={() => exit(onClose)}>{doneLabel}</button>
                  )}
                </div>
              </div>
            )}
          </footer>
        )}
      </div>
    </dialog>
  )
}

const cameraLayout = `
  .camera-layout {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
  }
  .camera-frame { width: min(100%, 900px, calc(max(0px, 100cqh - 56px) * 4 / 3)); }
  .camera-footer { display: grid; grid-template-rows: 44px 76px; }
  .camera-shutter-row, .camera-review { grid-row: 2; }
  .camera-toast { animation: camera-toast 1.6s both; }
  @keyframes camera-toast {
    0% { opacity: 0; }
    10%, 87% { opacity: 1; }
    100% { opacity: 0; visibility: hidden; }
  }
  @media (prefers-reduced-motion: reduce) {
    .camera-toast { animation-timing-function: steps(1, jump-end); }
  }
  @media (orientation: landscape) and (max-height: 520px) {
    .camera-layout {
      grid-template-columns: minmax(0, 1fr) clamp(112px, 19vw, 152px);
      grid-template-rows: minmax(0, 1fr);
    }
    .camera-layout[data-error="true"] { grid-template-columns: minmax(0, 1fr); }
    .camera-header {
      grid-area: 1 / 1;
      align-self: start;
      padding-top: max(6px, env(safe-area-inset-top));
    }
    .camera-view { grid-area: 1 / 1; }
    .camera-frame {
      width: min(100%, 900px, calc(max(0px, 100cqh - 36px) * 4 / 3));
      transform: translateY(-10px);
    }
    .camera-notices { top: 48px; }
    .camera-error { margin-top: 50px; }
    .camera-footer {
      grid-area: 1 / 2;
      grid-template-rows: minmax(44px, 1fr) 76px 44px minmax(44px, 1fr);
      justify-items: center;
      padding-top: max(6px, env(safe-area-inset-top));
    }
    .camera-shutter-row { display: contents; }
    .camera-thumbnail { grid-area: 1 / 1; align-self: start; justify-self: center; margin-top: 12px; }
    .camera-shutter { grid-area: 2 / 1; }
    .camera-zoom { grid-area: 3 / 1; }
    .camera-action { grid-area: 4 / 1; align-self: end; justify-self: center; max-width: calc(100% - 12px); }
    .camera-review { grid-area: 1 / 1 / -1; grid-template-columns: 1fr; align-content: center; }
    .camera-zoom-level[aria-pressed="false"] { display: none; }
    .camera-zoom-slider {
      top: 50%;
      bottom: auto;
      left: auto;
      right: calc(100% + 8px);
      width: min(260px, calc(100vw - 170px));
      translate: 0 -50%;
    }
  }
`
