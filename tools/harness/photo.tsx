/** Dev only: the camera and cropper with a fake portrait camera (like a phone held upright). Open /tools/harness/photo.html. */
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PhotoInput } from '../../src/components/PhotoInput'
import { PhotoRound } from '../../src/components/PhotoRound'
import type { Item } from '../../src/lib/types'
import '../../src/styles.css'

// A fake iPhone: portrait 1080 x 1920 frames, three back cameras, hardware zoom on the "Triple" one.
// Add ?nozoom to the URL to test digital zoom.
const noZoom = location.search.includes('nozoom')
const cam = document.createElement('canvas')
cam.width = 1080
cam.height = 1920
const g = cam.getContext('2d')!
const state = { zoom: 1, torch: false, device: 'back' }
let t = 0
setInterval(() => {
  t++
  g.save()
  g.fillStyle = state.torch ? '#fffbe6' : '#d9d4c7'
  g.fillRect(0, 0, 1080, 1920)
  g.translate(540, 960)
  g.scale(state.zoom, state.zoom)
  g.translate(-540, -960)
  g.fillStyle = '#555'
  g.beginPath()
  g.ellipse(540, 960, 260, 160, 0, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = '#222'
  g.lineWidth = 6
  for (let r = 40; r < 900; r += 80) g.strokeRect(540 - r * 1.2, 960 - r * 0.9, r * 2.4, r * 1.8)
  g.restore()
  g.fillStyle = '#c33'
  g.fillRect(40 + ((t * 8) % 1000), 100, 40, 40)
  g.fillStyle = '#000'
  g.font = '56px sans-serif'
  g.fillText(`${state.device} zoom ${state.zoom.toFixed(2)}`, 200, 1850)
}, 40)
const labels: Record<string, string> = { front: 'Front Camera', back: 'Back Camera', ultra: 'Back Ultra Wide Camera', triple: 'Back Triple Camera' }
navigator.mediaDevices.enumerateDevices = async () =>
  Object.entries(labels).map(([deviceId, label]) => ({ deviceId, label, kind: 'videoinput', groupId: 'g', toJSON: () => ({}) }) as MediaDeviceInfo)
navigator.mediaDevices.getUserMedia = async (c?: MediaStreamConstraints) => {
  const v = typeof c?.video === 'object' ? c.video : {}
  const want = (v.deviceId as { exact?: string } | undefined)?.exact
  if (want && !labels[want]) throw new DOMException('not found', 'OverconstrainedError')
  state.device = want ?? 'back'
  state.zoom = 1
  ;(window as unknown as { calls: unknown[] }).calls = []
  const stream = cam.captureStream(25)
  const track = stream.getVideoTracks()[0]
  const base = track.getSettings.bind(track)
  const hw = !noZoom && state.device === 'triple'
  track.getCapabilities = () => ({ deviceId: state.device, ...(hw ? { zoom: { min: 1, max: 15, step: 0.01 }, torch: true } : {}) }) as MediaTrackCapabilities
  track.getSettings = () => ({ ...base(), deviceId: state.device, width: 1080, height: 1920, ...(hw ? { zoom: state.zoom, torch: state.torch } : {}) }) as MediaTrackSettings
  track.applyConstraints = async (k?: MediaTrackConstraints) => {
    ;(window as unknown as { calls: unknown[] }).calls.push(JSON.stringify(k))
    await new Promise((r) => setTimeout(r, 60))
    const all = [k, ...((k?.advanced as object[] | undefined) ?? [])] as Array<Record<string, unknown> | undefined>
    for (const x of all) {
      if (hw && typeof x?.zoom === 'number') state.zoom = Math.min(15, Math.max(1, x.zoom))
      if (hw && typeof x?.torch === 'boolean') state.torch = x.torch
    }
  }
  return stream
}

function App() {
  const [files, setFiles] = useState<File[]>([])
  const [round, setRound] = useState(false)
  const fake = (id: string, name: string, code: string) => ({ id, name, code, type_id: 'T', data: {}, photos: [], status: 'verified', is_sample: false }) as unknown as Item
  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={() => setRound(true)}>Start round</button>
      {round && <PhotoRound items={[fake('a', 'Clip 18 mm gray', '00123'), fake('b', 'Stud M6 x 20', 'ST-6'), fake('c', 'Push nut M6', '')]} onClose={() => setRound(false)} />}
      <h1 className="text-[28px] font-extrabold">W-clip 18 mm gray</h1>
      <div className="rounded-2xl bg-panel p-4 text-mute">Part number 00123 · Clip · used on 100A, 200B</div>
      <div className="aspect-[4/3] w-full rounded-2xl bg-white" />
      <PhotoInput title="W-clip 18 mm gray" onFiles={(f) => setFiles((x) => [...x, ...f])} />
      <div id="out" className="grid grid-cols-2 gap-2">
        {files.map((f, i) => (
          <figure key={i} className="text-xs">
            <img src={URL.createObjectURL(f)} className="w-full bg-white" onLoad={(e) => (e.currentTarget.dataset.size = `${e.currentTarget.naturalWidth}x${e.currentTarget.naturalHeight}`)} />
            {f.name}
          </figure>
        ))}
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
