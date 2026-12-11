import { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { IconMore, IconPlus, IconX } from './icons'
import { Button } from './ui'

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
const reducedMotion = '(prefers-reduced-motion: reduce)'
const cardBottom = 'max(8px, env(safe-area-inset-bottom))'
const roundButton = 'grid size-11 cursor-pointer place-items-center rounded-full bg-black/45 text-white backdrop-blur'
const pillButton = 'flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-full'
const reviewButton = 'h-11 rounded-full! px-5! text-sm'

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
  return `${Number(zoom.toFixed(2))}×`.replace(/^0\./, '.')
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
  const sliderRef = useRef<HTMLInputElement>(null)
  const focusSlider = useRef(false)
  const levels = (controls.mode === 'hardware' ? [0.5, 1, 2, 4] : [1, 2, 3])
    .filter((zoom) => zoom >= controls.min && zoom <= controls.max)
  if (!levels.length) levels.push(controls.min)
  // The slider is logarithmic like the phone's own camera, so .5 – 1 – 2 – 4 are evenly spaced.
  const span = Math.log(controls.max / controls.min) || 1
  const toSlider = (zoom: number) => (1000 * Math.log(zoom / controls.min)) / span
  const fromSlider = (value: number) => controls.min * Math.exp((value / 1000) * span)

  useEffect(() => () => {
    window.clearTimeout(hideTimer.current)
    window.clearTimeout(holdTimer.current)
  }, [])

  useEffect(() => {
    if (!open) return
    if (focusSlider.current) {
      focusSlider.current = false
      sliderRef.current?.focus({ preventScroll: true })
    }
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

  function stopHold() {
    window.clearTimeout(holdTimer.current)
    if (held.current) scheduleHide()
  }

  function finishDrag() {
    dragging.current = false
    scheduleHide()
  }

  return (
    <>
      <button type="button" aria-label={`Zoom ${zoomText(controls.zoom)}`} aria-expanded={open} aria-keyshortcuts="ArrowDown"
        className={`${pillButton} col-start-1 row-start-1 justify-self-end touch-manipulation select-none [-webkit-touch-callout:none]`}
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
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown') return
          event.preventDefault()
          if (open) sliderRef.current?.focus({ preventScroll: true })
          else {
            focusSlider.current = true
            setOpen(true)
          }
        }}
        onClick={(event) => {
          if (held.current && event.detail !== 0) {
            held.current = false
            scheduleHide()
            return
          }
          const next = levels.find((level) => level > controls.zoom && !zoomMatches(controls.zoom, level)) ?? levels[0]
          onZoom(next)
          if (open) scheduleHide()
        }}>
        <span className={`grid h-9 min-w-12 place-items-center rounded-full bg-black/45 px-2 text-sm font-bold backdrop-blur ${controls.zoom === 1 ? 'text-white' : 'text-sun-soft'}`}>
          {zoomText(controls.zoom)}
        </span>
      </button>
      {open && (
        <div className="absolute bottom-full left-1/2 z-10 mb-2 w-[min(260px,100%)] -translate-x-1/2 rounded-full bg-black/60 px-4 backdrop-blur">
          <div className="relative flex h-11 items-center">
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-2 bottom-2">
              {levels.map((level) => (
                <span key={level} className="absolute h-1 w-px -translate-x-1/2 bg-white/60"
                  style={{ left: `${toSlider(level) / 10}%` }} />
              ))}
            </div>
            <input ref={sliderRef} type="range" aria-label="Zoom" aria-valuetext={zoomText(controls.zoom)}
              min={0} max={1000} step="any" value={toSlider(controls.zoom)}
              onFocus={() => window.clearTimeout(hideTimer.current)}
              onPointerDown={() => {
                dragging.current = true
                window.clearTimeout(hideTimer.current)
              }}
              onPointerUp={finishDrag} onPointerCancel={finishDrag} onLostPointerCapture={finishDrag} onBlur={finishDrag}
              onChange={(event) => {
                const zoom = fromSlider(event.currentTarget.valueAsNumber)
                onZoom(levels.find((level) => Math.abs(Math.log(level / zoom)) < 0.04) ?? zoom)
                if (document.activeElement !== event.currentTarget) scheduleHide()
              }}
              className="h-11 w-full cursor-pointer touch-none accent-sun" />
          </div>
        </div>
      )}
    </>
  )
}

export function CameraCapture({ title, subtitle, onPhoto, onClose, onFallback, doneLabel = 'Done', action, toast, anchor, closeOnUse = false }: {
  title?: string
  subtitle?: string
  onPhoto: (file: File) => void
  onClose: () => void
  onFallback: () => void
  doneLabel?: string
  action?: { label: string; onClick: () => void }
  toast?: string
  anchor?: HTMLElement | null
  /** Close the card after "Use photo" (one photo per opening, like a chat app). The photo round keeps it open. */
  closeOnUse?: boolean
}): JSX.Element {
  const cardRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const shutterRef = useRef<HTMLButtonElement>(null)
  const reviewRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const exitCallback = useRef<(() => void) | null>(null)
  const exitTimer = useRef(0)
  const cardDrag = useRef<{ id: number; startY: number; lastY: number; lastTime: number; velocity: number } | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const changeControls = useRef<((values: Partial<CameraValues>) => void) | null>(null)
  const captureRevision = useRef(0)
  const capturePending = useRef(false)
  const [status, setStatus] = useState<'starting' | 'live' | 'error'>('starting')
  const [controls, setControls] = useState<CameraControls | null>(null)
  const [preview, setPreview] = useState<File | null>(null)
  const [acceptedCount, setAcceptedCount] = useState(0)
  const [capturing, setCapturing] = useState(false)
  const [captureError, setCaptureError] = useState(false)
  const [flashing, setFlashing] = useState(false)
  const [entered, setEntered] = useState(false)
  const [closing, setClosing] = useState(false)
  const [dragOffset, setDragOffset] = useState<number | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [centeringToast, setCenteringToast] = useState<'pending' | 'visible' | 'done'>('pending')
  const pinch = useRef({
    pointers: new Map<number, { x: number; y: number }>(),
    start: null as { distance: number; zoom: number } | null,
    frame: 0,
    target: 1,
    value: 1,
  })

  useEffect(() => {
    const video = videoRef.current
    if (!video) return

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
      if (closed || document.hidden || requestPending || stream || !video) return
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
    }
  }, [])

  useEffect(() => {
    if (!flashing) return
    const timer = window.setTimeout(() => setFlashing(false), 110)
    return () => window.clearTimeout(timer)
  }, [flashing])

  const interactive = status === 'live' && !preview && !closing

  useLayoutEffect(() => {
    if (window.matchMedia(reducedMotion).matches) {
      setEntered(true)
      return
    }
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => setEntered(true))
    })
    return () => window.cancelAnimationFrame(frame)
  }, [])

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card) return
    const bodyStyle = document.body.style
    const previousPadding = bodyStyle.getPropertyValue('padding-bottom')
    const previousPriority = bodyStyle.getPropertyPriority('padding-bottom')

    const reserveSpace = (height: number) => {
      bodyStyle.paddingBottom = `${height + 16}px`
      if (!anchor) return
      const bottom = Number.parseFloat(window.getComputedStyle(card).bottom)
      const cardTop = window.innerHeight - bottom - height
      const distance = anchor.getBoundingClientRect().bottom - cardTop + 8
      if (distance > 0) {
        window.scrollBy({ top: distance, behavior: window.matchMedia(reducedMotion).matches ? 'instant' : 'smooth' })
      }
    }

    let height = card.getBoundingClientRect().height
    reserveSpace(height)
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || height === entry.contentRect.height) return
      height = entry.contentRect.height
      reserveSpace(height)
    })
    observer.observe(card)
    return () => {
      observer.disconnect()
      bodyStyle.setProperty('padding-bottom', previousPadding, previousPriority)
    }
  }, [anchor])

  const finishExit = useCallback(() => {
    const callback = exitCallback.current
    if (!callback) return
    exitCallback.current = null
    window.clearTimeout(exitTimer.current)
    stopRef.current?.()
    callback()
  }, [])

  const exit = useCallback((callback: () => void) => {
    if (exitCallback.current) return
    exitCallback.current = callback
    cardDrag.current = null
    setDragOffset(null)
    setClosing(true)
    if (window.matchMedia(reducedMotion).matches) finishExit()
    // A card dismissed before its entrance may have no transition to finish.
    else exitTimer.current = window.setTimeout(finishExit, 240)
  }, [finishExit])

  useEffect(() => () => window.clearTimeout(exitTimer.current), [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      exit(onClose)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [exit, onClose])

  useEffect(() => {
    if (toast) setCenteringToast('done')
    else if (status === 'live') setCenteringToast((previous) => previous === 'pending' ? 'visible' : previous)
  }, [status, toast])

  useEffect(() => {
    if (interactive) shutterRef.current?.focus({ preventScroll: true })
    else setMenuOpen(false)
  }, [interactive])

  useEffect(() => {
    if (preview && !closing) reviewRef.current?.focus({ preventScroll: true })
  }, [preview, closing])

  useEffect(() => {
    if (!menuOpen) return
    function closeOutside(event: Event) {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside, true)
    return () => document.removeEventListener('pointerdown', closeOutside, true)
  }, [menuOpen])

  function startCardDrag(event: PointerEvent<HTMLDivElement>) {
    if (!entered || closing || event.button !== 0 || cardDrag.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    cardDrag.current = { id: event.pointerId, startY: event.clientY, lastY: event.clientY, lastTime: event.timeStamp, velocity: 0 }
    setDragOffset(0)
  }

  function moveCardDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = cardDrag.current
    if (!drag || drag.id !== event.pointerId) return
    const elapsed = event.timeStamp - drag.lastTime
    if (elapsed > 0 && event.clientY !== drag.lastY) {
      drag.velocity = (event.clientY - drag.lastY) / elapsed
      drag.lastTime = event.timeStamp
      drag.lastY = event.clientY
    }
    setDragOffset(Math.max(0, event.clientY - drag.startY))
  }

  function endCardDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = cardDrag.current
    if (!drag || drag.id !== event.pointerId) return
    cardDrag.current = null
    setDragOffset(null)
    if (event.type !== 'pointerup') return
    const distance = event.clientY - drag.startY
    const elapsed = event.timeStamp - drag.lastTime
    const velocity = elapsed > 0 && event.clientY !== drag.lastY
      ? (event.clientY - drag.lastY) / elapsed
      : elapsed < 100 ? drag.velocity : 0
    if (distance > 110 || (distance > 24 && velocity > 0.65)) exit(onClose)
  }

  useEffect(() => {
    const gesture = pinch.current
    return () => {
      window.cancelAnimationFrame(gesture.frame)
      gesture.frame = 0
      gesture.start = null
      gesture.pointers.clear()
    }
  }, [interactive])

  function setZoom(zoom: number) {
    changeControls.current?.({ zoom })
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
    setAcceptedCount((count) => count + 1)
    setPreview(null)
    onPhoto(preview)
    if (closeOnUse) exit(onClose)
  }

  const showError = status === 'error' && !preview
  const torch = interactive ? controls?.torch : undefined
  const notice = toast || (centeringToast === 'visible' ? 'Put the part in the middle' : '')
  const done = `${doneLabel} · ${acceptedCount}`
  const offscreen = `translateY(calc(100% + ${cardBottom}))`

  const card = (
    <div ref={cardRef} role="dialog" aria-label={title || 'Camera'} inert={closing}
      className={`fixed inset-x-2 z-[60] mx-auto aspect-[4/3] overflow-hidden rounded-[36px] bg-black text-ink shadow-2xl ${dragOffset === null ? 'transition-transform ease-out motion-reduce:transition-none' : ''}`}
      style={{
        bottom: cardBottom,
        width: 'min(calc(100vw - 16px), 560px, calc((100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 24px) * 4 / 3))',
        transform: closing || !entered ? offscreen : `translateY(${dragOffset ?? 0}px)`,
        transitionDuration: closing ? '200ms' : '280ms',
      }}
      onTransitionEnd={(event) => {
        if (closing && event.target === event.currentTarget && event.propertyName === 'transform') finishExit()
      }}
    >
      <style>{cameraToastStyle}</style>
      <div className="absolute inset-0 touch-none overflow-hidden"
        onPointerDown={startPinch} onPointerMove={movePinch} onPointerUp={endPinch}
        onPointerCancel={endPinch} onLostPointerCapture={endPinch}>
        <video ref={videoRef} autoPlay playsInline muted aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full origin-center object-cover"
          style={{ transform: `scale(${digitalZoom})` }} />
        {preview ? (
          <PhotoImage file={preview} className="absolute inset-0 size-full bg-white object-cover" alt="Photo preview" />
        ) : status === 'live' ? (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0"
            style={{ background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0, 0, 0, .28) 100%)' }}>
            <IconPlus size={14} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-white/55" />
          </div>
        ) : (
          <div className="absolute inset-0 grid place-items-center bg-black">
            {!showError && <p role="status" className="text-sm text-white/70">Starting camera…</p>}
          </div>
        )}
        {flashing && <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-white/85" />}
      </div>

      <div aria-hidden="true" className="absolute inset-x-0 top-0 z-10 flex h-9 cursor-grab touch-none justify-center pt-2 active:cursor-grabbing"
        onPointerDown={startCardDrag} onPointerMove={moveCardDrag} onPointerUp={endCardDrag}
        onPointerCancel={endCardDrag} onLostPointerCapture={endCardDrag}>
        <span className="h-[5px] w-10 rounded-full bg-white/70" />
      </div>
      <button type="button" aria-label="Close camera" onClick={() => exit(onClose)}
        className={`absolute top-3 left-3 z-20 ${roundButton}`}>
        <IconX />
      </button>
      <div className="pointer-events-none absolute inset-x-16 top-[21px] z-10 flex flex-col items-center gap-1.5">
        {title && (
          <div className="flex max-w-full items-baseline gap-1.5 rounded-full bg-black/45 px-3 py-1 leading-tight backdrop-blur">
            <h2 className="min-w-0 truncate text-sm font-bold">{title}</h2>
            {subtitle && <p className="max-w-[60%] shrink-0 truncate text-[13px] text-white/70">· {subtitle}</p>}
          </div>
        )}
        <div role="status" className="max-w-full">
          {notice && (
            <p key={toast ? `toast:${toast}` : 'centering'} className="camera-toast rounded-full bg-black/60 px-3 py-1 text-center text-[13px] leading-tight text-white backdrop-blur"
              onAnimationEnd={toast ? undefined : () => setCenteringToast('done')}>
              {notice}
            </p>
          )}
        </div>
      </div>
      {interactive && (
        <div ref={menuRef} className="absolute top-3 right-3 z-20">
          <button type="button" aria-label="Camera options" aria-expanded={menuOpen}
            className={roundButton} onClick={() => setMenuOpen((open) => !open)}>
            <IconMore />
          </button>
          {menuOpen && (
            <div className="absolute top-full right-0 mt-1.5 w-max max-w-[calc(100vw-40px)] rounded-2xl bg-black/70 p-1 text-white backdrop-blur">
              {torch !== undefined && (
                <button type="button" aria-label={torch ? 'Light off' : 'Light on'}
                  className="block min-h-11 w-full cursor-pointer rounded-xl px-3 text-left text-sm hover:bg-white/10"
                  onClick={() => {
                    changeControls.current?.({ torch: !torch })
                    setMenuOpen(false)
                  }}>
                  {torch ? 'Light off' : 'Light on'}
                </button>
              )}
              <button type="button" aria-label="Use the phone's camera"
                className="block min-h-11 w-full cursor-pointer rounded-xl px-3 text-left text-sm hover:bg-white/10"
                onClick={() => exit(onFallback)}>
                Use the phone's camera
              </button>
            </div>
          )}
        </div>
      )}

      {showError && (
        <div className="absolute inset-x-4 top-[62px] bottom-3 flex flex-col items-center justify-center gap-3 text-center">
          <p role="alert" className="max-w-xs text-sm text-white/70">The camera could not start. Allow camera access for this site.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="ghost" aria-label="Use the phone's camera" className={`${reviewButton} bg-white! text-black!`}
              onClick={() => exit(onFallback)}>Use the phone's camera</Button>
            <Button variant="ghost" aria-label="Close" className={`${reviewButton} bg-black/50! backdrop-blur`}
              onClick={() => exit(onClose)}>Close</Button>
          </div>
        </div>
      )}
      {preview ? (
        <div ref={reviewRef} role="group" aria-label="Review photo" tabIndex={-1}
          className="absolute inset-x-3 bottom-3.5 flex justify-center gap-2 focus:outline-none">
          <Button variant="ghost" aria-label="Retake photo" className={`${reviewButton} bg-black/50! font-normal! backdrop-blur`}
            onClick={() => setPreview(null)}>Retake</Button>
          <Button variant="ghost" aria-label="Use photo" className={`${reviewButton} bg-white! text-black!`}
            onClick={acceptPhoto}>Use photo</Button>
        </div>
      ) : interactive && (
        <>
          {captureError && (
            <div className="pointer-events-none absolute inset-x-3 bottom-[102px] flex justify-center">
              <p role="alert" className="rounded-full bg-black/60 px-3 py-1 text-center text-[13px] text-rose backdrop-blur">
                Could not take the photo. Try again.
              </p>
            </div>
          )}
          <div className="absolute inset-x-3 bottom-3.5 grid grid-cols-[minmax(0,1fr)_80px_minmax(0,1fr)] items-center gap-2">
            {controls && <ZoomPicker controls={controls} onZoom={setZoom} />}
            <button ref={shutterRef} type="button" aria-label="Take photo" disabled={capturing} onClick={() => void capture()}
              className="group col-start-2 row-start-1 grid size-20 cursor-pointer place-items-center rounded-full disabled:cursor-not-allowed disabled:opacity-50">
              <span className="grid size-full place-items-center rounded-full border-2 border-white/40 transition-transform group-active:scale-[.92] motion-reduce:transition-none">
                <span className="size-[68px] rounded-full bg-white" />
              </span>
            </button>
            {(action || acceptedCount > 0) && (
              <button type="button" aria-label={action?.label ?? done} onClick={action?.onClick ?? (() => exit(onClose))}
                className={`${pillButton} col-start-3 row-start-1 max-w-full justify-self-start`}>
                <span className="block h-9 max-w-full truncate rounded-full bg-black/45 px-4 text-sm leading-9 font-bold text-white backdrop-blur">
                  {action?.label ?? done}
                </span>
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )

  return createPortal(
    <>
      {/* Give an anchor at the end of the page room to clear the home indicator inset. */}
      {anchor && <div aria-hidden="true" style={{ height: `calc(${cardBottom} - 8px)` }} />}
      {card}
    </>,
    document.body,
  )
}

const cameraToastStyle = `
  .camera-toast { animation: camera-toast 1.6s both; }
  @keyframes camera-toast {
    0% { opacity: 0; }
    10%, 87% { opacity: 1; }
    100% { opacity: 0; visibility: hidden; }
  }
  @media (prefers-reduced-motion: reduce) {
    .camera-toast { animation-timing-function: steps(1, jump-end); }
  }
`
