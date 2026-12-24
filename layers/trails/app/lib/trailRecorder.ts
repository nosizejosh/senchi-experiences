/**
 * The clip (#129, D286): the camera's picture with the treasures drawn on it
 * and a light frame, recorded on the phone by the browser itself. No sound.
 * Loaded on the first tap of Record. MP4 first (WhatsApp, Instagram and
 * iPhones take it); WebM where a browser can't make MP4.
 */
export interface DrawnPin { x: number, y: number, size: number, label: string, found: boolean }
export interface Clip { blob: Blob, seconds: number, still: Blob | null, width: number, height: number }
export interface Recording { stop: () => void }

const TYPES = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
export const clipType = () => typeof MediaRecorder === 'undefined' ? null : TYPES.find(t => MediaRecorder.isTypeSupported(t)) ?? null

/** The clip's long side; the other keeps the screen's shape, so pins sit where the guest saw them */
const LONG = 1280
function round (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath()
  c.moveTo(x + r, y)
  c.arcTo(x + w, y, x + w, y + h, r)
  c.arcTo(x + w, y + h, x, y + h, r)
  c.arcTo(x, y + h, x, y, r)
  c.arcTo(x, y, x + w, y, r)
  c.closePath()
}

/** Draws one frame: the picture filling the shape as the screen shows it, the pins, then the frame along the bottom */
export function drawFrame (c: CanvasRenderingContext2D, video: HTMLVideoElement, w: number, h: number, pins: DrawnPin[], words: { title: string, line: string }) {
  c.fillStyle = '#111'
  c.fillRect(0, 0, w, h)
  const [vw, vh] = [video.videoWidth || w, video.videoHeight || h]
  const k = Math.max(w / vw, h / vh)
  c.drawImage(video, (w - vw * k) / 2, (h - vh * k) / 2, vw * k, vh * k)
  // Sizes are for a picture 720 across its short side
  const u = Math.min(w, h) / 720
  c.textBaseline = 'middle'
  c.textAlign = 'center'
  for (const p of pins) {
    const r = 46 * p.size * u
    const [x, y] = [p.x * w, p.y * h]
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.fillStyle = p.found ? '#0b7a78' : '#f2b33d'
    c.fill()
    // The gem, as on the screen's pins
    c.strokeStyle = p.found ? '#fff' : '#222'
    c.lineWidth = r / 9
    c.lineJoin = 'round'
    c.beginPath()
    for (const [i, [dx, dy]] of ([[-0.3, -0.38], [0.3, -0.38], [0.48, -0.1], [0, 0.44], [-0.48, -0.1]] as const).entries()) {
      if (i) c.lineTo(x + dx * r, y + dy * r)
      else c.moveTo(x + dx * r, y + dy * r)
    }
    c.closePath()
    c.moveTo(x - 0.48 * r, y - 0.1 * r)
    c.lineTo(x + 0.48 * r, y - 0.1 * r)
    c.stroke()
    c.font = `700 ${26 * u}px system-ui, sans-serif`
    const tw = Math.min(w * 0.8, c.measureText(p.label).width)
    const tx = Math.max(tw / 2 + 24 * u, Math.min(w - tw / 2 - 24 * u, x))
    round(c, tx - tw / 2 - 16 * u, y + r + 10 * u, tw + 32 * u, 44 * u, 22 * u)
    c.fillStyle = 'rgba(20,24,22,.82)'
    c.fill()
    c.fillStyle = '#fff'
    c.fillText(p.label, tx, y + r + 33 * u, w * 0.8)
  }
  c.fillStyle = 'rgba(20,24,22,.82)'
  c.fillRect(0, h - 128 * u, w, 128 * u)
  c.textAlign = 'left'
  c.fillStyle = '#fff'
  c.font = `800 ${34 * u}px system-ui, sans-serif`
  c.fillText(words.title, 32 * u, h - 82 * u, w - 64 * u)
  c.font = `500 ${25 * u}px system-ui, sans-serif`
  c.fillText(words.line, 32 * u, h - 40 * u, w - 64 * u)
}

/** Records until `seconds` pass or stop() is called; `done` gets null when it was too short. Null when this browser can't record at all */
export function recordClip (o: { video: HTMLVideoElement, shape: { width: number, height: number }, pins: () => DrawnPin[], words: { title: string, line: string }, seconds: number, tick: (s: number) => void, done: (c: Clip | null) => void }): Recording | null {
  const type = clipType()
  const canvas = document.createElement('canvas')
  // Even numbers: video encoders refuse odd sizes
  const k = LONG / Math.max(1, o.shape.width, o.shape.height)
  canvas.width = Math.max(2, Math.round(o.shape.width * k / 2) * 2)
  canvas.height = Math.max(2, Math.round(o.shape.height * k / 2) * 2)
  const c = canvas.getContext('2d')
  if (!type || !c) return null
  const stream = canvas.captureStream(30)
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 2_500_000 })
  const parts: Blob[] = []
  const began = performance.now()
  let still: Promise<Blob | null> | null = null
  let ended = false
  const draw = () => {
    if (ended) return
    drawFrame(c, o.video, canvas.width, canvas.height, o.pins(), o.words)
    // A small first picture for the album's wall, as its own clips have (320 px)
    if (!still) {
      const s = document.createElement('canvas')
      s.width = Math.round(320 * canvas.width / canvas.height)
      s.height = 320
      s.getContext('2d')?.drawImage(canvas, 0, 0, s.width, s.height)
      still = new Promise(r => s.toBlob(r, 'image/jpeg', 0.78))
    }
    const s = (performance.now() - began) / 1000
    o.tick(s)
    if (s >= o.seconds) stop()
    else requestAnimationFrame(draw)
  }
  let took = 0
  function stop () {
    if (ended) return
    ended = true
    took = Math.min(o.seconds, (performance.now() - began) / 1000)
    if (rec.state !== 'inactive') rec.stop()
  }
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
  rec.onerror = () => { stop() }
  rec.onstop = async () => {
    stream.getTracks().forEach(t => t.stop())
    const blob = new Blob(parts, { type: type.split(';')[0] })
    // Under a second is a slip of the finger, not a clip
    o.done(blob.size && took >= 1 ? { blob, seconds: Math.round(took), still: await still, width: canvas.width, height: canvas.height } : null)
  }
  rec.start(1000)
  draw()
  return { stop }
}
