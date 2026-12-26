#!/usr/bin/env node
/**
 * Draws the Near you sheet's map (#889, D382): the coast, the lake, the rivers,
 * the main roads and the borders of Ghana, from Natural Earth (public domain),
 * into layers/catalogue/app/lib/ghanaMap.ts. Run by hand when the data changes:
 *
 *   node scripts/near-map.mjs <folder>
 *
 * The folder holds these files from github.com/nvkelso/natural-earth-vector,
 * geojson/: ne_10m_admin_0_countries, ne_10m_lakes,
 * ne_10m_rivers_lake_centerlines and ne_10m_roads (.geojson).
 *
 * Units are nearMap.ts's: web mercator, 100 to a degree of longitude, from
 * 4° W and 12° N, so a map company's tiles would lie on the same places.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
if (!dir) throw new Error('Say which folder holds the Natural Earth files')
const BOX = [-3.6, 4.3, 1.6, 11.4]
/** The neighbours' land goes past everything the map can show (nearMap.ts's keepView), or the sea would start where they are cut */
const AROUND = [-7, 1, 5, 15]
const merc = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI
const at = ([lng, lat]) => [(lng + 4) * 100, (merc(12) - merc(lat)) * 100]
const read = name => JSON.parse(readFileSync(join(dir, `${name}.geojson`), 'utf8')).features
const lines = (c) => !c?.length ? [] : typeof c[0][0] === 'number' ? [c] : c.flatMap(lines)
const inside = ([x, y]) => x >= BOX[0] && x <= BOX[2] && y >= BOX[1] && y <= BOX[3]

/** Douglas-Peucker: drops points closer than `tol` units to the line without them */
function thin(p, tol) {
  if (p.length < 3) return p
  const [a, b] = [p[0], p.at(-1)]
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  let far = 0
  let k = 0
  for (let i = 1; i < p.length - 1; i++) {
    const d = len ? Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / len : Math.hypot(p[i][0] - a[0], p[i][1] - a[1])
    if (d > far) { far = d; k = i }
  }
  return far <= tol ? [a, b] : [...thin(p.slice(0, k + 1), tol).slice(0, -1), ...thin(p.slice(k), tol)]
}
/** A ring starts and ends in one place, so it is thinned in two halves */
const thinRing = (p, tol) => { const m = p.length >> 1; return [...thin(p.slice(0, m + 1), tol).slice(0, -1), ...thin(p.slice(m), tol)] }
const n = v => String(Math.round(v * 10) / 10)
function path(p, close) {
  let [x, y] = p[0].map(v => Math.round(v * 10) / 10)
  let d = `M${n(x)} ${n(y)}`
  for (const q of p.slice(1)) {
    const [X, Y] = q.map(v => Math.round(v * 10) / 10)
    if (X === x && Y === y) continue
    d += `l${n(X - x)} ${n(Y - y)}`
    ;[x, y] = [X, Y]
  }
  return d + (close ? 'z' : '')
}
/** A ring cut to the box (Sutherland-Hodgman), so the neighbours don't bring all of West Africa */
function cut(ring, box) {
  let out = ring
  for (const [axis, v, keep] of [[0, box[0], 1], [0, box[2], -1], [1, box[1], 1], [1, box[3], -1]]) {
    const src = out
    out = []
    src.forEach((q, i) => {
      const p = src.at(i - 1)
      const [inP, inQ] = [(p[axis] - v) * keep >= 0, (q[axis] - v) * keep >= 0]
      if (inP !== inQ) { const t = (v - p[axis]) / (q[axis] - p[axis]); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]) }
      if (inQ) out.push(q)
    })
  }
  return out
}
/** The parts of a line inside the box */
const runs = l => l.reduce((r, p) => { if (inside(p)) r.at(-1).push(p); else if (r.at(-1).length) r.push([]); return r }, [[]]).filter(r => r.length > 1)

const land = read('ne_10m_admin_0_countries')
const ringsOf = (f, box = BOX) => lines(f.geometry?.coordinates).map(r => cut(r, box)).filter(r => r.length > 3)
const isGhana = f => f.properties.ADM0_A3 === 'GHA'
const draw = (rings, tol) => rings.map(r => thinRing([...r, r[0]].map(at), tol)).filter(r => r.length > 3).map(r => path(r, true)).join('')
const neighbours = draw(land.filter(f => !isGhana(f)).flatMap(f => ringsOf(f, AROUND)), 1)
const ghana = draw(land.filter(isGhana).flatMap(f => ringsOf(f)), 0.4)
const lake = draw(read('ne_10m_lakes').filter(f => f.properties.name === 'Lake Volta').flatMap(f => ringsOf(f)), 0.4)
const rivers = read('ne_10m_rivers_lake_centerlines').filter(f => /River/.test(f.properties.featurecla)).flatMap(f => lines(f.geometry?.coordinates)).flatMap(runs).map(l => path(thin(l.map(at), 0.5))).join('')
const roads = read('ne_10m_roads').flatMap(f => lines(f.geometry?.coordinates)).flatMap(runs).map(l => path(thin(l.map(at), 0.3))).join('')

const out = `/**
 * Made by scripts/near-map.mjs from Natural Earth (public domain): don't edit it by hand.
 * Ghana and its neighbours, Lake Volta, the rivers and the main roads, as SVG paths in nearMap.ts's units.
 */
export const GHANA_MAP = {
  neighbours: '${neighbours}',
  ghana: '${ghana}',
  lake: '${lake}',
  rivers: '${rivers}',
  roads: '${roads}'
}
`
writeFileSync(new URL('../layers/catalogue/app/lib/ghanaMap.ts', import.meta.url), out)
console.log(Object.entries({ neighbours, ghana, lake, rivers, roads }).map(([k, v]) => `${k} ${v.length}`).join(', '), `total ${out.length} bytes`)
