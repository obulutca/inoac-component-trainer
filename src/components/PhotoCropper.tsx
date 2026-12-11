import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { IconPlus, IconX } from './icons'
import { Button, ErrorBox, Loading } from './ui'

const OUTPUT_WIDTH = 1600
const OUTPUT_HEIGHT = 1200
const MAX_ZOOM = 4
const center = { x: 0, y: 0 }

type Point = { x: number; y: number }
type Size = { width: number; height: number }
type Picture = Size & { source: ImageBitmap | HTMLImageElement }
type View = { zoom: number; turns: number; offset: Point }

const initialView: View = { zoom: 1, turns: 0, offset: center }

function photoScale(picture: Picture, view: View) {
  const sideways = view.turns % 2 === 1
  const width = sideways ? picture.height : picture.width
  const height = sideways ? picture.width : picture.height
  return view.zoom * Math.min(OUTPUT_WIDTH / width, OUTPUT_HEIGHT / height)
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function fitOffset(picture: Picture, view: View): View {
  const scale = photoScale(picture, view)
  const sideways = view.turns % 2 === 1
  const width = (sideways ? picture.height : picture.width) * scale
  const height = (sideways ? picture.width : picture.height) * scale
  // Keep covered axes filled, and keep the whole photo visible along padded axes.
  const maxX = Math.abs(width - OUTPUT_WIDTH) / 2
  const maxY = Math.abs(height - OUTPUT_HEIGHT) / 2
  return {
    ...view,
    offset: {
      x: clamp(view.offset.x, -maxX, maxX),
      y: clamp(view.offset.y, -maxY, maxY),
    },
  }
}

function zoomAt(picture: Picture, view: View, target: number, from = center, to = from): View {
  const zoom = clamp(target, 1, MAX_ZOOM)
  const ratio = zoom / view.zoom
  return fitOffset(picture, {
    ...view,
    zoom,
    offset: {
      x: to.x + (view.offset.x - from.x) * ratio,
      y: to.y + (view.offset.y - from.y) * ratio,
    },
  })
}

function drawPhoto(ctx: CanvasRenderingContext2D, picture: Picture, view: View) {
  const scale = photoScale(picture, view)
  const width = picture.width * scale
  const height = picture.height * scale

  ctx.fillStyle = '#fff'
  ctx.fillRect(-OUTPUT_WIDTH / 2, -OUTPUT_HEIGHT / 2, OUTPUT_WIDTH, OUTPUT_HEIGHT)
  ctx.save()
  ctx.translate(view.offset.x, view.offset.y)
  ctx.rotate(view.turns * Math.PI / 2)
  ctx.drawImage(picture.source, -width / 2, -height / 2, width, height)
  ctx.restore()
}

function gesture(pointers: Map<number, Point>) {
  const [first, second] = pointers.values()
  if (!first) return null
  if (!second) return { point: first, distance: 0 }
  return {
    point: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    distance: Math.hypot(first.x - second.x, first.y - second.y),
  }
}

export function PhotoCropper(props: {
  file: File
  title?: string
  onDone: (file: File) => void
  onSkip: () => void
  onCancel: () => void
}): JSX.Element {
  const { file, title, onDone, onSkip, onCancel } = props
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const previewRef = useRef<HTMLCanvasElement>(null)
  const pointers = useRef(new Map<number, Point>())
  const pendingSave = useRef<object | null>(null)
  const [decoded, setDecoded] = useState<{ file: File; picture: Picture | null }>()
  const [view, setView] = useState(initialView)
  const [stage, setStage] = useState<Size>({ width: 0, height: 0 })
  const [saveStatus, setSaveStatus] = useState<{ picture: Picture; failed: boolean }>()
  const current = decoded?.file === file ? decoded : undefined
  const picture = current?.picture
  const saving = saveStatus?.picture === picture && saveStatus?.failed === false
  const saveFailed = saveStatus?.picture === picture && saveStatus?.failed === true
  const frameWidth = Math.max(0, Math.min(900, stage.width - 24, (stage.height - 16) * OUTPUT_WIDTH / OUTPUT_HEIGHT))
  const frameScale = frameWidth / OUTPUT_WIDTH

  useLayoutEffect(() => {
    const previousFocus = document.activeElement
    dialogRef.current?.focus()
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus()
    }
  }, [])

  useLayoutEffect(() => {
    const element = stageRef.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        const { width, height } = entry.contentRect
        setStage({ width, height })
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => () => {
    pendingSave.current = null
    pointers.current.clear()
  }, [file])

  useEffect(() => {
    setDecoded(undefined)
    let disposed = false
    let bitmap: ImageBitmap | undefined
    let image: HTMLImageElement | undefined
    let url: string | undefined

    function releaseUrl() {
      if (url === undefined) return
      URL.revokeObjectURL(url)
      url = undefined
    }

    async function decode(): Promise<Picture | null> {
      if (typeof createImageBitmap === 'function') {
        try {
          const source = await createImageBitmap(file, { imageOrientation: 'from-image' })
          if (disposed) {
            source.close()
            return null
          }
          bitmap = source
          return { source, width: source.width, height: source.height }
        } catch {
          // The image element may support formats the bitmap decoder cannot open.
        }
      }

      if (disposed) return null
      const source = new Image()
      image = source
      try {
        url = URL.createObjectURL(file)
        source.src = url
        await source.decode()
        return { source, width: source.naturalWidth, height: source.naturalHeight }
      } catch {
        return null
      } finally {
        releaseUrl()
      }
    }

    void decode().then((picture) => {
      if (disposed) return
      setView(initialView)
      setSaveStatus(undefined)
      setDecoded({ file, picture })
    })

    return () => {
      disposed = true
      bitmap?.close()
      image?.removeAttribute('src')
      releaseUrl()
    }
  }, [file])

  useLayoutEffect(() => {
    const canvas = previewRef.current
    if (!canvas || !picture || !frameScale) return
    const density = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.round(stage.width * density)
    const height = Math.round(stage.height * density)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.resetTransform()
    ctx.clearRect(0, 0, width, height)
    ctx.setTransform(
      frameScale * width / stage.width, 0, 0, frameScale * height / stage.height,
      width / 2, height / 2,
    )
    drawPhoto(ctx, picture, view)
  }, [picture, view, stage, frameScale])

  useEffect(() => {
    const element = stageRef.current
    if (!element || !picture || !frameScale) return

    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const anchor = {
        x: (event.clientX - rect.left - rect.width / 2) / frameScale,
        y: (event.clientY - rect.top - rect.height / 2) / frameScale,
      }
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1
      const factor = Math.exp(-event.deltaY * unit * 0.002)
      setView((previous) => zoomAt(picture, previous, previous.zoom * factor, anchor))
    }

    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [picture, frameScale])

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!picture || !frameScale || event.button !== 0 || pointers.current.size >= 2) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    if (!picture || !frameScale || !pointers.current.has(event.pointerId)) return
    const before = gesture(pointers.current)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const after = gesture(pointers.current)
    if (!before || !after) return
    const rect = event.currentTarget.getBoundingClientRect()
    const inFrame = (point: Point): Point => ({
      x: (point.x - rect.left - rect.width / 2) / frameScale,
      y: (point.y - rect.top - rect.height / 2) / frameScale,
    })
    const from = inFrame(before.point)
    const to = inFrame(after.point)
    const factor = before.distance > 0 && after.distance > 0 ? after.distance / before.distance : 1
    setView((previous) => zoomAt(picture, previous, previous.zoom * factor, from, to))
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId)
  }

  function changeZoom(zoom: number) {
    if (picture) setView((previous) => zoomAt(picture, previous, zoom))
  }

  function rotate() {
    if (!picture) return
    setView((previous) => {
      const next = { ...previous, turns: (previous.turns + 1) % 4 }
      const ratio = photoScale(picture, next) / photoScale(picture, previous)
      return fitOffset(picture, {
        ...next,
        offset: { x: -previous.offset.y * ratio, y: previous.offset.x * ratio },
      })
    })
  }

  function cancel() {
    pendingSave.current = null
    onCancel()
  }

  function usePhoto() {
    if (!picture || pendingSave.current) return
    const request = {}
    pendingSave.current = request
    setSaveStatus({ picture, failed: false })

    const finish = (blob: Blob | null) => {
      if (pendingSave.current !== request) return
      pendingSave.current = null
      if (!blob) {
        setSaveStatus({ picture, failed: true })
        return
      }
      setSaveStatus(undefined)
      onDone(new File([blob], `crop-${Date.now()}.jpg`, { type: 'image/jpeg' }))
    }

    try {
      const canvas = document.createElement('canvas')
      canvas.width = OUTPUT_WIDTH
      canvas.height = OUTPUT_HEIGHT
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        finish(null)
        return
      }
      ctx.translate(OUTPUT_WIDTH / 2, OUTPUT_HEIGHT / 2)
      ctx.imageSmoothingQuality = 'high'
      drawPhoto(ctx, picture, view)
      canvas.toBlob(finish, 'image/jpeg', 0.9)
    } catch {
      finish(null)
    }
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') cancel()
      else usePhoto()
    }
    if (event.key === 'Tab') {
      const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')
      const first = controls[0]
      const last = controls[controls.length - 1]
      const focus = document.activeElement
      if ((!event.shiftKey && focus === last) || (event.shiftKey && (focus === first || focus === event.currentTarget))) {
        event.preventDefault()
        if (event.shiftKey) last?.focus()
        else first?.focus()
      }
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={handleKey}
      className="fixed inset-0 z-[60] flex flex-col bg-ground focus:outline-none"
      style={{ paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)' }}
    >
      <header className="pt-safe flex shrink-0 items-center justify-between gap-3 px-3 pb-2 sm:px-5">
        <h2 id={titleId} className="min-w-0 truncate text-lg font-bold">{title || 'Crop photo'}</h2>
        <Button variant="ghost" onClick={cancel} className="shrink-0">
          <IconX /> Cancel
        </Button>
      </header>
      <div
        ref={stageRef}
        className={`relative grid min-h-0 flex-1 touch-none select-none place-items-center overflow-hidden bg-deep ${picture ? 'cursor-grab active:cursor-grabbing' : ''}`}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        {picture ? (
          <>
            <canvas ref={previewRef} aria-label="Photo preview" className="pointer-events-none absolute inset-0 h-full w-full" />
            {frameWidth > 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none relative aspect-[4/3] shadow-[0_0_0_100vmax_rgba(0,0,0,0.65)]"
                style={{ width: frameWidth }}
              >
                <div className="absolute inset-0 grid place-items-center text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                  <span className="absolute top-0 left-0 size-[8%] rounded-tl-md border-t-2 border-l-2" />
                  <span className="absolute top-0 right-0 size-[8%] rounded-tr-md border-t-2 border-r-2" />
                  <span className="absolute bottom-0 left-0 size-[8%] rounded-bl-md border-b-2 border-l-2" />
                  <span className="absolute right-0 bottom-0 size-[8%] rounded-br-md border-r-2 border-b-2" />
                  <span className="absolute h-[62%] w-[72%] rounded-[50%] border border-dashed border-white/65" />
                  <IconPlus size={20} />
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="mx-3">
            {current ? <ErrorBox>This photo couldn’t be opened.</ErrorBox> : <Loading label="Opening photo…" />}
          </div>
        )}
      </div>
      {picture && (
        <footer className="pb-safe mx-auto w-full max-w-[940px] shrink-0 px-3 pt-2 sm:px-5">
          {saveFailed && <p role="alert" className="pb-1 text-sm text-rose">Couldn’t save the photo. Try again.</p>}
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
            <label className="flex min-h-11 flex-1 items-center gap-3 text-sm font-bold">
              Zoom
              <input
                type="range"
                min={1}
                max={MAX_ZOOM}
                step={0.01}
                value={view.zoom}
                onChange={(event) => changeZoom(event.currentTarget.valueAsNumber)}
                className="h-11 min-w-0 flex-1 cursor-pointer accent-sun"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button onClick={rotate} className="px-3">Rotate</Button>
              <Button onClick={onSkip} disabled={saving} className="px-3">Use as is</Button>
              <Button variant="azure" onClick={usePhoto} disabled={saving} className="flex-1 whitespace-nowrap px-3">
                {saving ? 'Saving…' : 'Use photo'}
              </Button>
            </div>
          </div>
        </footer>
      )}
    </div>
  )
}
