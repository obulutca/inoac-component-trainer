/** Dev only: the camera and cropper with a fake portrait camera (like a phone held upright). Open /tools/harness/photo.html. */
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PhotoInput } from '../../src/components/PhotoInput'
import '../../src/styles.css'

// A fake camera: 1080 x 1920 (portrait), a grey part in the middle and a moving dot.
const cam = document.createElement('canvas')
cam.width = 1080
cam.height = 1920
const g = cam.getContext('2d')!
let t = 0
setInterval(() => {
  t++
  g.fillStyle = '#d9d4c7'
  g.fillRect(0, 0, 1080, 1920)
  g.fillStyle = '#555'
  g.beginPath()
  g.ellipse(540, 960, 260, 160, 0, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#c33'
  g.fillRect(40 + ((t * 8) % 1000), 100, 40, 40)
  g.fillStyle = '#000'
  g.font = '60px sans-serif'
  g.fillText('TOP', 480, 80)
}, 40)
navigator.mediaDevices.getUserMedia = async () => cam.captureStream(25)

function App() {
  const [files, setFiles] = useState<File[]>([])
  return (
    <div className="flex flex-col gap-4">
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
