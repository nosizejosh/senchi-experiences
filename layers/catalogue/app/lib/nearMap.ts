/**
 * The map in the Near you sheet (#889, D382): where things sit on it, and
 * whose pictures it shows. Pure; tests/unit/catalogue/near-map.test.ts.
 *
 * Units: web mercator, 100 to a degree of longitude, from 4° W and 12° N. It
 * is the projection every map company's tiles use, so ours and theirs line up.
 */
export const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI
const TOP = mercator(12)
export const toUnits = (p: { lat: number, lng: number }) => ({ x: (p.lng + 4) * 100, y: (TOP - mercator(p.lat)) * 100 })
export const fromUnits = (u: { x: number, y: number }) => ({ lng: u.x / 100 - 4, lat: (Math.atan(Math.exp((TOP - u.y / 100) * Math.PI / 180)) * 360 / Math.PI) - 90 })

/**
 * A map company's pictures, in place of our own drawing. `url` has {z}, {x}
 * and {y}; `credit` is what its licence asks to be shown on the map.
 */
export interface MapTiles { url: string, credit: string, company: string, size: number, maxZoom: number }
/**
 * Whose map it is: null is our own drawing, which asks nobody and costs
 * nothing. To change it, set it here (the company's key goes in the url: it is
 * public, so lock it to our address in its dashboard), and name the company in
 * the privacy notice's Near me paragraph: it then sees each guest's IP address
 * and the part of the map they look at, and near-map.test.ts fails until the
 * notice says so. What was compared: docs/code/47-near-you.md.
 */
export const MAP_TILES: MapTiles | null = null

/** What the map shows: its middle, in units, and how many units fit across */
export interface MapView { x: number, y: number, across: number }
/** Closest and furthest: our lines are rough, so no closer than about 25 km across (a company's streets go to 2 km); all of Ghana at the far end */
export const CLOSEST = MAP_TILES ? 2 : 22
export const FURTHEST = 520
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
/** Keeps the middle over Ghana and the zoom in bounds */
export const keepView = (v: MapView): MapView => ({ x: clamp(v.x, 60, 530), y: clamp(v.y, 80, 740), across: clamp(v.across, CLOSEST, FURTHEST) })
/** The place a tap at (px, py) on a map `width` × `height` pixels means */
export const placeAt = (v: MapView, px: number, py: number, width: number, height: number) => fromUnits({ x: v.x + (px - width / 2) * v.across / width, y: v.y + (py - height / 2) * v.across / width })
/** Where a place sits on the screen, in pixels */
export function pixelsOf(v: MapView, p: { lat: number, lng: number }, width: number, height: number) {
  const u = toUnits(p)
  return { x: width / 2 + (u.x - v.x) * width / v.across, y: height / 2 + (u.y - v.y) * width / v.across }
}

/** The names that fit: the biggest towns first, none over another or under the pin */
export function labelsFor<T extends { name: string, lat: number, lng: number, rank: number }>(towns: T[], v: MapView, width: number, height: number, pin?: { x: number, y: number } | null): Array<T & { x: number, y: number }> {
  const most = v.across > 260 ? 1 : v.across > 90 ? 2 : 3
  const out: Array<T & { x: number, y: number, w: number }> = []
  for (const t of [...towns].filter(t => t.rank <= most).sort((a, b) => a.rank - b.rank)) {
    const p = pixelsOf(v, t, width, height)
    const w = 18 + t.name.length * 8
    if (p.x < 6 || p.y < 12 || p.x + w > width || p.y > height - 12) continue
    if (pin && p.x + w > pin.x - 20 && p.x < pin.x + 20 && p.y + 10 > pin.y - 50 && p.y - 10 < pin.y - 6) continue
    if (out.every(o => p.x + w < o.x - 6 || p.x - 6 > o.x + o.w || Math.abs(p.y - o.y) > 20)) out.push({ ...t, ...p, w })
  }
  return out
}

/** The pictures that cover a view, and where each goes, in pixels */
export function tilesFor(v: MapView, width: number, height: number, t: MapTiles): Array<{ key: string, src: string, left: number, top: number, size: number }> {
  const world = 36_000
  const z = clamp(Math.round(Math.log2(world / v.across * width / t.size)), 0, t.maxZoom)
  const count = 2 ** z
  const each = world / count
  const scale = width / v.across
  // The world's top left corner, in our units
  const [ox, oy] = [(-180 + 4) * 100, (TOP - 180) * 100]
  const [left, top] = [v.x - width / 2 / scale, v.y - height / 2 / scale]
  const out = []
  for (let y = Math.floor((top - oy) / each); oy + y * each < top + height / scale; y++) {
    for (let x = Math.floor((left - ox) / each); ox + x * each < left + width / scale; x++) {
      if (x < 0 || y < 0 || x >= count || y >= count) continue
      out.push({ key: `${z}/${x}/${y}`, src: t.url.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)), left: (ox + x * each - left) * scale, top: (oy + y * each - top) * scale, size: each * scale })
    }
  }
  return out
}
