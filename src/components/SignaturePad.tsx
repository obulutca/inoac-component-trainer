import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Button, ErrorBox, Modal } from './ui'

type Point = { x: number; y: number }

// The guide and white background are HTML, so only transparent ink is exported.
function trimmedPng(canvas: HTMLCanvasElement) {
  const { width, height } = canvas
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
  let left = width, right = -1, top = height, bottom = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!pixels[(y * width + x) * 4 + 3]) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = y
    }
  }
  if (right < 0) throw new Error('No ink')
  const out = document.createElement('canvas')
  const w = right - left + 1
  const h = bottom - top + 1
  // Bound very tall strokes and dense drawings as well as normal signatures.
  for (const size of [600, 450, 300]) {
    const scale = Math.min((size - 8) / w, (size * 0.7 - 8) / h, 3)
    out.width = Math.ceil(w * scale) + 8
    out.height = Math.ceil(h * scale) + 8
    out.getContext('2d')!.drawImage(canvas, left, top, w, h, 4, 4, w * scale, h * scale)
    const image = out.toDataURL('image/png')
    if (image.startsWith('data:image/png;base64,') && image.length < 300000) return image
  }
  throw new Error('Image too large')
}

export function SignaturePad({ title, name, onSave, onClose }: {
  title: string
  name: string
  onSave: (image: string) => Promise<void>
  onClose: () => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const stroke = useRef<{ id: number; last: Point; mid: Point } | null>(null)
  const [drawn, setDrawn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  useLayoutEffect(() => {
    const pad = ref.current!
    const ratio = Math.min(3, Math.max(2, window.devicePixelRatio || 1))
    pad.width = Math.round(pad.clientWidth * ratio)
    pad.height = Math.round(pad.clientHeight * ratio)
    const ctx = pad.getContext('2d')!
    ctx.lineWidth = 2.6 * ratio
    ctx.lineCap = 'round'
    ctx.strokeStyle = getComputedStyle(pad).color
  }, [])

  function point(e: PointerEvent<HTMLCanvasElement>) {
    const pad = e.currentTarget
    const rect = pad.getBoundingClientRect()
    return { x: (e.clientX - rect.left) * pad.width / rect.width, y: (e.clientY - rect.top) * pad.height / rect.height }
  }

  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (busy || stroke.current || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = point(e)
    stroke.current = { id: e.pointerId, last: p, mid: p }
  }

  function draw(e: PointerEvent<HTMLCanvasElement>, end = false) {
    const s = stroke.current
    if (!s || s.id !== e.pointerId) return
    const p = point(e)
    const mid = end ? p : { x: (s.last.x + p.x) / 2, y: (s.last.y + p.y) / 2 }
    const ctx = e.currentTarget.getContext('2d')!
    ctx.beginPath()
    ctx.moveTo(s.mid.x, s.mid.y)
    ctx.quadraticCurveTo(s.last.x, s.last.y, mid.x, mid.y)
    ctx.stroke()
    if (mid.x !== s.mid.x || mid.y !== s.mid.y) setDrawn(true)
    stroke.current = end ? null : { ...s, last: p, mid }
  }

  function clear() {
    const pad = ref.current!
    pad.getContext('2d')!.clearRect(0, 0, pad.width, pad.height)
    stroke.current = null
    setDrawn(false)
    setError(false)
  }

  async function save() {
    if (!drawn || busy || stroke.current) return
    setBusy(true)
    setError(false)
    try {
      await onSave(trimmedPng(ref.current!))
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  return (
    <Modal title={title} onClose={() => { if (!busy) onClose() }}>
      <div className="flex flex-col gap-4">
        <p className="font-bold [overflow-wrap:anywhere]">{name}</p>
        <div className="relative overflow-hidden rounded-xl bg-white text-ground">
          <canvas ref={ref} aria-label="Sign here" className="block h-[220px] w-full touch-none select-none"
            onPointerDown={start} onPointerMove={(e) => draw(e)} onPointerUp={(e) => draw(e, true)}
            onLostPointerCapture={(e) => { if (stroke.current?.id === e.pointerId) stroke.current = null }} />
          <span className="pointer-events-none absolute inset-x-4 bottom-2 border-t border-ground/40 pt-1 text-center text-sm">Sign above</span>
        </div>
        {error && <ErrorBox>Could not save the signature. Try again.</ErrorBox>}
        <div className="flex gap-2">
          <Button disabled={busy || !drawn} onClick={clear}>Clear</Button>
          <Button className="ml-auto" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button variant="azure" disabled={busy || !drawn} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </Modal>
  )
}
