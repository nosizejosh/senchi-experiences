/**
 * Turning round inside a photo (#137, D287), drawn with the browser's own
 * WebGL: no 3D library, so it is a few kilobytes and loads only when a guest
 * opens a place. One picture is wrapped round the viewer as far as it goes
 * (360 for a full photo, less for a panorama or a wide photo); the same few
 * lines draw it for a phone and for each eye of a headset (WebXR VR).
 */
const VERT = 'attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}'
const FRAG = `precision highp float;varying vec2 v;uniform sampler2D t;uniform mat3 r;uniform vec4 e;uniform vec2 s;
void main(){vec3 d=normalize(r*vec3(mix(e.x,e.y,v.x*.5+.5),mix(e.z,e.w,v.y*.5+.5),-1.));
vec2 u=vec2(atan(d.x,-d.z)/s.x+.5,.5-asin(clamp(d.y,-1.,1.))/s.y);
if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)gl_FragColor=vec4(.07,.07,.07,1.);else gl_FragColor=vec4(texture2D(t,u).rgb,1.);}`

const D = Math.PI / 180
export interface Spans { across: number, down: number }
/** How far the picture reaches, in degrees: a full 360 photo is 360 by 180; anything else keeps the photo's own shape */
export const spansOf = (spread: number, width: number, height: number): Spans =>
  ({ across: spread, down: Math.min(180, spread * height / Math.max(1, width)) })

export interface Look { yaw: number, pitch: number, fov: number }
/** Keeps the view on the picture: a 360 photo goes round for ever, a narrower one stops at its edges */
export function within (l: Look, s: Spans, shape: { width: number, height: number }): Look {
  const fov = Math.max(25, Math.min(l.fov, 80, s.down))
  const wide = 2 * Math.atan(Math.tan(fov / 2 * D) * shape.width / Math.max(1, shape.height)) / D
  const yaw = s.across >= 360 ? ((l.yaw + 180) % 360 + 360) % 360 - 180 : Math.max(-Math.max(0, (s.across - wide) / 2), Math.min(Math.max(0, (s.across - wide) / 2), l.yaw))
  const tall = Math.max(0, (s.down - fov) / 2)
  return { fov, yaw, pitch: Math.max(-tall, Math.min(tall, l.pitch)) }
}
/** Turns the view: columns of a 3 × 3, right by yaw then up by pitch */
export function turned (yaw: number, pitch: number): number[] {
  const [cy, sy, cp, sp] = [Math.cos(yaw * D), Math.sin(yaw * D), Math.cos(pitch * D), Math.sin(pitch * D)]
  return [cy, 0, sy, -sy * sp, cp, cy * sp, -sy * cp, -sp, cy * cp]
}

export interface Scenery { draw: (l: Look) => void, headset: (onEnd: () => void) => Promise<void>, end: () => void }

/** Throws when the browser has no WebGL or the photo's host won't share its pixels: the page then shows the flat photo */
export function openScenery (canvas: HTMLCanvasElement, img: HTMLImageElement, spread: number): Scenery {
  const opts = { alpha: false, antialias: false, xrCompatible: false }
  const gl = (canvas.getContext('webgl2', opts) ?? canvas.getContext('webgl', opts)) as WebGLRenderingContext | null
  if (!gl) throw new Error('no WebGL')
  const part = (type: number, text: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, text)
    gl.compileShader(s)
    return s
  }
  const prog = gl.createProgram()!
  gl.attachShader(prog, part(gl.VERTEX_SHADER, VERT))
  gl.attachShader(prog, part(gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('no shader')
  gl.useProgram(prog)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const at = gl.getAttribLocation(prog, 'p')
  gl.enableVertexAttribArray(at)
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
  const u = (n: string) => gl.getUniformLocation(prog, n)
  const [r, e, s] = [u('r'), u('e'), u('s')]

  // A phone's graphics chip has a largest picture; a bigger photo is drawn down to it (4096 is plenty for a phone)
  const most = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)
  let source: HTMLImageElement | HTMLCanvasElement = img
  if (img.naturalWidth > most || img.naturalHeight > most) {
    const k = most / Math.max(img.naturalWidth, img.naturalHeight)
    source = document.createElement('canvas')
    source.width = Math.round(img.naturalWidth * k)
    source.height = Math.round(img.naturalHeight * k)
    source.getContext('2d')!.drawImage(img, 0, 0, source.width, source.height)
  }
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  if (gl.getError() !== gl.NO_ERROR) throw new Error('no picture')
  const spans = spansOf(spread, img.naturalWidth, img.naturalHeight)
  gl.uniform2f(s, spans.across * D, spans.down * D)

  const paint = (matrix: number[] | Float32Array, edges: [number, number, number, number]) => {
    gl.uniformMatrix3fv(r, false, matrix)
    gl.uniform4f(e, ...edges)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  let session: XRSessionLike | null = null
  return {
    draw (l) {
      if (session) return
      const w = canvas.clientWidth * Math.min(2, devicePixelRatio || 1)
      const h = canvas.clientHeight * Math.min(2, devicePixelRatio || 1)
      if (canvas.width !== Math.round(w) || canvas.height !== Math.round(h)) {
        canvas.width = Math.round(w)
        canvas.height = Math.round(h)
      }
      gl.viewport(0, 0, canvas.width, canvas.height)
      const y = Math.tan(l.fov / 2 * D)
      const x = y * canvas.width / Math.max(1, canvas.height)
      paint(turned(l.yaw, l.pitch), [-x, x, -y, y])
    },
    async headset (onEnd) {
      const xr = (navigator as { xr?: XRLike }).xr!
      const x = await xr.requestSession('immersive-vr')
      session = x
      try {
        await (gl as unknown as { makeXRCompatible: () => Promise<void> }).makeXRCompatible()
        const Layer = (globalThis as unknown as { XRWebGLLayer: new (s: XRSessionLike, g: unknown) => XRLayerLike }).XRWebGLLayer
        const layer = new Layer(x, gl)
        await x.updateRenderState({ baseLayer: layer })
        const space = await x.requestReferenceSpace('local')
        x.addEventListener('end', () => {
          session = null
          gl.bindFramebuffer(gl.FRAMEBUFFER, null)
          onEnd()
        })
        const frame = (_t: number, f: XRFrameLike) => {
          if (!session) return
          x.requestAnimationFrame(frame)
          const pose = f.getViewerPose(space)
          if (!pose) return
          gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer)
          for (const view of pose.views) {
            const v = layer.getViewport(view)
            gl.viewport(v.x, v.y, v.width, v.height)
            const p = view.projectionMatrix
            const m = view.transform.matrix
            paint([m[0]!, m[1]!, m[2]!, m[4]!, m[5]!, m[6]!, m[8]!, m[9]!, m[10]!], [(p[8]! - 1) / p[0]!, (p[8]! + 1) / p[0]!, (p[9]! - 1) / p[5]!, (p[9]! + 1) / p[5]!])
          }
        }
        x.requestAnimationFrame(frame)
      }
      catch (err) {
        session = null
        await x.end().catch(() => {})
        throw err
      }
    },
    end () {
      session?.end().catch(() => {})
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }
}

/** Only where the browser has a headset to show it in (Meta Quest, Apple Vision Pro) */
export const hasHeadset = async () => await (navigator as { xr?: XRLike }).xr?.isSessionSupported('immersive-vr').catch(() => false) ?? false

/* The parts of WebXR used here; TypeScript's DOM types don't carry them */
interface XRLike { isSessionSupported: (m: string) => Promise<boolean>, requestSession: (m: string) => Promise<XRSessionLike> }
interface XRSessionLike extends EventTarget { updateRenderState: (s: { baseLayer: unknown }) => void | Promise<void>, requestReferenceSpace: (t: string) => Promise<unknown>, requestAnimationFrame: (f: (t: number, x: XRFrameLike) => void) => number, end: () => Promise<void> }
interface XRViewLike { projectionMatrix: Float32Array, transform: { matrix: Float32Array } }
interface XRFrameLike { getViewerPose: (s: unknown) => { views: XRViewLike[] } | null }
interface XRLayerLike { framebuffer: WebGLFramebuffer | null, getViewport: (v: XRViewLike) => { x: number, y: number, width: number, height: number } }
