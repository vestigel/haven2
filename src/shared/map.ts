import {
  inStation,
  nearSubway,
  inTunnel,
  line,
  onStairs,
  opening,
  stairHeight,
  station,
  trackHeight,
  tunnel,
} from './subway.ts'
import { clamp, random, type Box, type Point } from './math.ts'
import { floodRiver } from './water.ts'
import { nearRail } from './railway.ts'
import {
  bridges,
  riverCenter,
  riverLevel,
  mapWidth,
  sidewalks,
  touchesRoad,
  originalStreets,
  westStreets,
  centralStreets,
  streets,
  originalAvenues,
  northAvenues,
  avenues,
  bounds,
  mapDepth,
  city,
  bridgeAt,
  riverDepth,
} from './city.ts'
export {
  railAt,
  railPose,
  railSamples,
  railHeight,
  railOffset,
  stationDistance,
  initialDistance,
  loop,
} from './railway.ts'
export { inTunnel } from './subway.ts'

export * from './city.ts'
export const coast = bounds.east
export const ramps = [
  { x: 3, z: -10, w: 4.8, d: 9, h: 2.1 },
  { x: -56, z: 8, w: 6, d: 13, h: 5 },
  { x: -103, z: 59, w: 7, d: 14, h: 7 },
  { x: 18, z: 65, w: 6, d: 10, h: 4 },
  { x: -159, z: -120, w: 11, d: 19, h: 9 },
  { x: -25, z: 108, w: 7, d: 10, h: 2.7 },
  { x: 0, z: -110, w: 7, d: 12, h: 4 },
  { x: -238, z: -45, w: 7, d: 9, h: 3 },
]
export const RESTORE_MS = 5000
export const terrainBottom = -80
export type Crater = Point & { radius: number; until: number; depthScale?: number }

// Keep the radius fixed. Only the depth changes, independently for each blast.
export function fillCraters(craters: Crater[], now: number) {
  if (!craters.some((c) => c.until - now <= RESTORE_MS)) return craters
  return craters
    .filter((c) => c.until > now)
    .map((c) => {
      const depthScale = Math.min(1, (c.until - now) / RESTORE_MS)
      return depthScale === (c.depthScale ?? 1) ? c : { ...c, depthScale }
    })
}

export function craterDepth(c: Crater, dx: number, dz: number, limit: number, falloff = 1) {
  const t = (dx * dx + dz * dz) / (c.radius * c.radius)
  return t < 1 ? Math.min(limit, c.radius * 0.32 * (1 - t) ** 2 * falloff) * (c.depthScale ?? 1) : 0
}

const smooth = (x: number) => {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}
// Level a building's footprint at its center elevation, including enough
// clearance for the doorway, ladder and 2 m terrain mesh. Blasts cut it later.
export function createTerrain(hills: { x: number; z: number; radius: number; height: number }[]) {
  const pads: { x: number; z: number; w: number; d: number; base: number }[] = []
  function natural(x: number, z: number) {
    let h = 0
    for (const hill of hills) {
      const r = Math.hypot(x - hill.x, z - hill.z)
      if (r < hill.radius) h += hill.height * smooth(1 - r / hill.radius)
    }
    return h - smooth((x - 30) / 20) * 0.78
  }
  function foundation(x: number, z: number, w: number, d: number) {
    const base = natural(x, z)
    const reach = Math.hypot(w, d) / 2 + 8
    if (x + reach > 30 || hills.some((h) => Math.hypot(x - h.x, z - h.z) < h.radius + reach))
      pads.push({ x, z, w, d, base })
    return base
  }
  function height(x: number, z: number) {
    let h = natural(x, z)
    for (const pad of pads) {
      const gap = Math.max(Math.abs(x - pad.x) - pad.w / 2, Math.abs(z - pad.z) - pad.d / 2)
      if (gap <= 2) return pad.base
      if (gap < 8) h += (pad.base - h) * smooth((8 - gap) / 6)
    }
    return h
  }
  return { foundation, height }
}
const terrain = createTerrain([])

export function ground(x: number, z: number, craters: Crater[] = [], inside = false) {
  if (bridgeAt(x, z)) return 0
  if (onStairs(x, z)) return stairHeight(x)
  if (inside && inStation(x, z) && z >= station.edge) return station.platform
  if (inside && inTunnel(x, z)) return line.bed
  if (opening(x, z)) return trackHeight(x)
  return terrainHeight(x, z, craters)
}
export function terrainHeight(x: number, z: number, craters: Crater[] = []) {
  let h = terrain.height(x, z) - riverDepth(x, z)
  // Protect the lining, including the lips of the open cuts, from stacked blasts.
  let bottom = terrainBottom
  if (!craters.length) return h
  if (inTunnel(x, z)) bottom = tunnel.ceiling + 0.6
  else if (
    z >= line.north - 1 &&
    z <= line.south + 1 &&
    ((x >= line.west - 2 && x <= tunnel.west + 2) || (x >= tunnel.east - 2 && x <= line.east + 2))
  )
    return 0
  // Newer blasts remain when an older crater heals. Cap the actual cut
  // before scaling its depth so even the deepest floor moves on the first tick.
  const edge = Math.min(x - bounds.west, bounds.east - x, z - bounds.north, bounds.south - z)
  for (let i = craters.length - 1; i >= 0 && h > bottom; i--) {
    const c = craters[i]
    if (Math.abs(x - c.x) > c.radius || Math.abs(z - c.z) > c.radius) continue
    h -= craterDepth(c, x - c.x, z - c.z, h - bottom, smooth((edge - 1) / 4))
  }
  return Math.max(bottom, h)
}
// A person in water can wade out. Sample the same river-connected mesh
// as the renderer, only when an actor actually needs a water contact.
const waterCache = new WeakMap<Crater[], { cuts: Crater[]; wet: Uint8Array }>()
export function wadingFloor(x: number, z: number, craters: Crater[], floor: number) {
  if (floor >= riverLevel - 1 || inTunnel(x, z) || opening(x, z)) return floor
  const stride = mapWidth / 2 + 1
  let cache = waterCache.get(craters)
  if (!cache || cache.cuts.length !== craters.length || craters.some((c, i) => c !== cache!.cuts[i])) {
    const wet = floodRiver((i) =>
      terrainHeight(bounds.west + (i % stride) * 2, bounds.north + Math.floor(i / stride) * 2, craters),
    )
    cache = { cuts: craters.slice(), wet }
    waterCache.set(craters, cache)
  }
  const index = Math.round((z - bounds.north) / 2) * stride + Math.round((x - bounds.west) / 2)
  return cache.wet[index] ? riverLevel - 1 : floor
}

const barriers = bridges.flatMap((b) =>
  [-1, 1].map((side) => ({
    x: b.x + side * (b.w / 2 - 0.25),
    z: b.z,
    y: 0.54,
    w: 0.32,
    d: b.d,
    h: 1.08,
  })),
)
export function nearScenery(x: number, z: number, r: number) {
  const boxes = nearSubway(x, z, r)
  if (z - r < -255)
    for (const rail of barriers)
      if (Math.abs(x - rail.x) < r + rail.w / 2 && Math.abs(z - rail.z) < r + rail.d / 2) boxes.push(rail)
  return boxes
}

// Both the mesh and contact solver use the same endpoints, including on hills.
export const wedges = ramps.map((r) => {
  const back = r.z - r.d / 2,
    front = r.z + r.d / 2,
    base = ground(r.x, front)
  const height = r.h + Math.max(0, ground(r.x, back) - base)
  return {
    ...r,
    back,
    front,
    base,
    height,
    top: (z: number) => base + height * clamp((front - z) / r.d, 0, 1),
  }
})
export function surface(x: number, z: number, craters: Crater[], y: number) {
  let h = ground(x, z, craters, y < tunnel.ceiling)
  if (y < tunnel.ceiling && inTunnel(x, z)) return h
  for (const r of wedges)
    if (Math.abs(x - r.x) <= r.w / 2 && z >= r.back && z <= r.front) h = Math.max(h, r.top(z))
  return h
}
export function district(p: Point) {
  if (onStairs(p.x, p.z) || (p.y < tunnel.ceiling && inStation(p.x, p.z))) return 'Central Station'
  if (p.y < tunnel.ceiling && inTunnel(p.x, p.z)) return 'City Subway'
  if (bridgeAt(p.x, p.z)) return 'River Crossing'
  if (p.z < -262 && p.z > -330) return 'Riverfront'
  if (p.x < city.west + 16) return 'Cliffside'
  if (p.z < -275) return 'North Hills'
  if (p.z > 105) return 'South Bluffs'
  if (p.x > 27) return 'Haven Beach'
  if (p.x > -16) return 'Ocean Drive'
  if (p.z < -98) return 'North Quarter'
  if (p.x < -170) return 'West Central'
  return p.x > -85 ? 'Palm Heights' : 'West End'
}

export type Part = Box & {
  id: number
  kind: 'wall' | 'entry' | 'floor' | 'stairs' | 'roof' | 'palm' | 'pine' | 'light' | 'crate' | 'signal'
  side: number
  curve?: -1 | 1
  style: number
  level: number
  building: number
}
export const parts: Part[] = []
const grid = new Map<number, Part[]>()
function part(
  kind: Part['kind'],
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  style = 0,
  level = 0,
  side = 0,
  building = -1,
) {
  const p = { kind, x, y, z, w, h, d, style, level, side, building, id: parts.length }
  parts.push(p)
  return p
}
function indexPart(p: Part) {
  const { x, z, w, d } = p
  for (let a = Math.floor((x - w / 2) / 10); a <= Math.floor((x + w / 2) / 10); a++)
    for (let b = Math.floor((z - d / 2) / 10); b <= Math.floor((z + d / 2) / 10); b++) {
      const k = a * 1000 + b
      if (!grid.has(k)) grid.set(k, [])
      grid.get(k)!.push(p)
    }
}
export function nearby(x: number, z: number, r: number, y = 0, halfHeight = Infinity) {
  const result = new Set<Part>()
  for (let a = Math.floor((x - r) / 10); a <= Math.floor((x + r) / 10); a++)
    for (let b = Math.floor((z - r) / 10); b <= Math.floor((z + r) / 10); b++) {
      const group = grid.get(a * 1000 + b)
      if (group)
        for (const p of group)
          if (
            Math.abs(p.y - y) <= halfHeight + p.h / 2 &&
            Math.abs(p.x - x) <= r + p.w / 2 &&
            Math.abs(p.z - z) <= r + p.d / 2
          )
            result.add(p)
    }
  return result
}
export const storey = 3.6
export const ladders: { x: number; z: number; top: number; anchors: number[] }[] = []
export const ladderPanels = new Set<number>()
export const buildings: {
  x: number
  z: number
  w: number
  d: number
  base: number
  bottom: number
  radius: number
  floors: number
  style: number
}[] = []
// Foundations above the subway stop at its lining, even during repair.
export function risingBox(id: number, top: number): Box {
  const { x, z, w, d, bottom } = buildings[id]
  const h = Math.max(0.34, top - bottom)
  return { x, z, w, d, h, y: top - h / 2 }
}

// Re-site whole lots by their persistent building ID. The legacy batches below
// still allocate the same walls, slabs, ladders and loose-block IDs in order.
const relocated: Record<number, [number, number]> = {
  9: [-134, -99],
  10: [-80, -99],
  11: [-26, -99],
  12: [-98, 117],
  13: [-84, 102],
  14: [-76, 109],
  15: [-24, 117],
  16: [-29, 72],
  20: [-284, -99],
  21: [-341, 72],
  22: [-226, 53],
  25: [-249, 57],
  26: [-273, -106],
  27: [-213, 129],
  28: [-199, 72],
  31: [-209, 112],
  32: [-186, -99],
  33: [-186, 122],
  34: [-182, 129],
  36: [-338, -270],
  38: [-189, -270],
  40: [-166, -270],
  42: [-156, -277],
  43: [-81, -227],
  44: [-38, -270],
  46: [23, -221],
  49: [-264, -170],
  53: [-368, -63],
  54: [-343, -63],
  59: [-431, -345],
  60: [-397, -274],
  61: [-397, -131],
  63: [-401, 41],
  64: [-401, 124],
  65: [-334, -348],
  66: [-368, -236],
  67: [-341, -108],
  68: [-248, -107],
  69: [-236, 121],
  71: [-298, -354],
  72: [-275, -354],
  73: [-292, 111],
  74: [-109, 106],
  76: [-127, -352],
  77: [-182, -329],
  78: [-107, -227],
  81: [-107, -170],
  82: [-56, -184],
  83: [-155, -353],
  84: [-33, -202],
  85: [-104, -350],
  86: [23, -236],
  87: [-38, -317],
  88: [-23, -340],
  89: [-45, -349],
}
const rounded = new Set([
  1, 3, 5, 18, 23, 31, 35, 39, 43, 45, 47, 52, 55, 59, 62, 65, 69, 71, 76, 78, 82, 86, 88,
])
function building(x: number, z: number, nx: number, nz: number, floors: number, style: number) {
  const id = buildings.length,
    w = nx * 4,
    d = nz * 4
  if (relocated[id]) [x, z] = relocated[id]
  const bottom = nearSubway(x, z, Math.max(w, d) / 2 + 1).length ? tunnel.ceiling + 0.6 : terrainBottom
  buildings.push({
    x,
    z,
    w,
    d,
    floors,
    style,
    bottom,
    radius: rounded.has(id) ? 4 : 0,
    base: terrain.foundation(x, z, w, d),
  })
  for (let l = 0; l < floors; l++) {
    for (let s = 0; s < 4; s++) {
      const horizontal = s % 2 === 0,
        count = horizontal ? nx : nz
      for (let i = 0; i < count; i++) {
        const u = (i + 0.5 - count * 0.5) * 4,
          sign = s < 2 ? 1 : -1
        part(
          'wall',
          x + (horizontal ? u : (sign * (w - 0.44)) / 2),
          l * 3.6 + 1.8,
          z + (horizontal ? (sign * (d - 0.44)) / 2 : u),
          horizontal ? 4 : 0.44,
          3.6,
          horizontal ? 0.44 : 4,
          style,
          l,
          s,
          id,
        )
      }
    }
  }
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++)
      part(
        'roof',
        x + (i + 0.5 - nx / 2) * 4,
        floors * 3.6 + 0.17,
        z + (j + 0.5 - nz / 2) * 4,
        4,
        0.34,
        4,
        style,
        floors,
        0,
        id,
      )
}
const rng = random(1942)
building(-21, 3, 4, 7, 4, 0)
building(-21, 42 + 14, 4, 5, 3, 3)
for (let i = 0; i < 3; i++)
  for (let j = 0; j < 3; j++) {
    if (i === 2 && j !== 0) continue
    const x = originalStreets[i] + 26.5,
      z = (originalAvenues[j] + originalAvenues[j + 1]) / 2 + (j === 0 ? -7 : 0)
    building(x, z, 6, j === 0 ? 4 : 7, 2 + Math.floor(rng() * 5), 1 + ((i + j) % 5))
  }
for (let i = 0; i < 3; i++) building(-134 + i * 54, -97, 6, 1, 3 + i * 2, i + 1)
for (let i = 0; i < 5; i++) building(-114 + i * 30, 98, 5, 1, 2 + (i % 2), 5 - i)
for (const z of [-92, -70, -53, -32, -15, 1, 17, 39, 57, 76, 98]) {
  part('palm', 11, 3.4, z, 0.55, 6.8, 0.55, Math.floor(rng() * 4))
  if (z !== 1) part('palm', -10, 3.4, z + 2, 0.55, 6.8, 0.55, Math.floor(rng() * 4))
  for (const x of [-149, -96, -63, -43]) {
    part('palm', x === -43 && z === 98 ? -41.2 : x, 3.4, z, 0.55, 6.8, 0.55, Math.floor(rng() * 4))
  }
}
for (let z = -150; z < 160; z += 8 + 10 * rng()) {
  const x = 22 + rng() * 15
  part('palm', x, ground(x, z) + 3.4, z, 0.65, 6.8, 0.65, Math.floor(rng() * 5))
}
for (const x of originalStreets) {
  for (const z of [-62, -6, 19, 54, 80]) part('light', x + 8.5, 3.3, z, 0.28, 6.6, 0.28)
  for (const z of originalAvenues) part('signal', x - 8.6, 3, z + 8.8, 0.35, 6, 0.35)
}
for (const [x, z] of [
  [-9, 7],
  [-10.2, 7],
  [-9, 5.7],
  [14, 26],
  [14, 27.4],
  [-44, 6],
  [-41, -51],
  [-40, -51],
  [15, -34],
])
  part('crate', x, 0.6, z, 1.2, 1.2, 1.2)

// All original wall and roof IDs are stable across saved rooms. Cut out
// entrances and append the interior pieces only after the original city.
function interior(id: number) {
  const b = buildings[id]
  const front = b.z > 90 ? -1 : 1
  const doorX = b.x - (b.w % 8 ? 4 : 2)
  const walls = parts.filter((p) => p.building === id && p.kind === 'wall')
  const door = walls.find((p) => p.level === 0 && p.side === (front > 0 ? 0 : 2) && p.x === doorX)!
  door.kind = 'entry'
  door.h = 0.8
  door.y = storey - door.h / 2
  const ladderZ = b.z + Math.max(0, b.d / 2 - 6)
  const anchors = walls.filter((p) => p.side === 1 && p.z === ladderZ).map((p) => p.id)
  for (const anchor of anchors) ladderPanels.add(anchor)
  ladders.push({ x: b.x + b.w / 2 + 0.62, z: ladderZ, top: b.floors * storey + 0.34, anchors })

  // A through lane next to each flight leads back to the start of the next
  // flight, even in the shallow shop buildings along the edge of town.
  const stairZ = b.z - front * (b.d === 4 ? 0.76 : 1.25)
  const width = b.d === 4 ? 1.48 : 2.2
  const left = b.x - 3.6,
    right = b.x + 3.6
  for (let level = 0; level < b.floors; level++) {
    const deck = level * storey
    const slab = (x0: number, x1: number, z0: number, z1: number) => {
      for (let x = x0; x < x1 - 0.01; x += 4)
        for (let z = z0; z < z1 - 0.01; z += 4) {
          const w = Math.min(4, x1 - x),
            d = Math.min(4, z1 - z)
          // Start the outer slab at the facade on both sides so the
          // quarter-circle corner always occupies one complete tile.
          const cx = b.radius && x0 === right ? x1 - (x - x0) - w / 2 : x + w / 2
          part('floor', cx, deck - 0.1, z + d / 2, w, 0.2, d, b.style, level, 0, id)
        }
    }
    const west = b.x - b.w / 2,
      east = b.x + b.w / 2,
      north = b.z - b.d / 2,
      south = b.z + b.d / 2
    if (level === 0) slab(west, east, north, south)
    else {
      slab(west, left, north, south)
      slab(right, east, north, south)
      slab(left, right, north, stairZ - width / 2)
      slab(left, right, stairZ + width / 2, south)
    }
    if (level + 1 < b.floors)
      part('stairs', b.x, deck + storey / 2, stairZ, 7.2, storey, width, b.style, level, 0, id)
  }
}
for (const id of buildings.keys()) interior(id)

// Append the west blocks after all legacy IDs, including interior panels.
const firstWest = buildings.length
for (const [i, x] of westStreets.entries()) {
  const mid = x + 26.5
  building(mid, -62, 6, 4, 3 + i, i + 2)
  building(mid, 3, i === 1 ? 4 : 6, 7, 6 - i, (i + 4) % 6)
  building(mid, 59, 5, 6, 3 + (i % 2), i)
  building(mid, -97, 6, 1, 2 + i, 5 - i)
  for (const side of [-1, 1]) building(mid + side * 13, 98, 5, 1, 2 + (i % 2), i + 1)
  for (const z of [-62, -6, 19, 54, 80]) part('light', x + 8.5, 3.3, z, 0.28, 6.6, 0.28)
  for (const z of originalAvenues) part('signal', x - 8.6, 3, z + 8.8, 0.35, 6, 0.35)
  for (const z of [-71, -54, -14, 1, 17, 44, 59, 74]) {
    for (const side of [-1, 1]) part('palm', mid + side * 16, 3.4, z, 0.55, 6.8, 0.55, Math.floor(rng() * 4))
  }
}
for (let i = firstWest; i < buildings.length; i++) interior(i)
// Append the north grid last so every saved panel ID in the old city still matches.
const firstNorth = buildings.length
for (const [row, z] of northAvenues.entries()) {
  for (const [col, x] of centralStreets.entries()) {
    part('signal', x - 8.6, 3, z + 8.8, 0.35, 6, 0.35)
    part('light', x + 8.5, 3.3, z + 32, 0.28, 6.6, 0.28)
    if (x === city.east) continue
    const mid = x + 26.5,
      style = (row * 3 + col) % 6
    // Leave a passage behind the original shops along the southernmost row.
    const depth = row === 2 ? 4 : 6
    building(mid, z + (row === 2 ? 26 : 28), 5 + (col % 2), depth, 3 + ((row + col * 3) % 5), style)
    if (!row) building(mid, z - 14, 5, 1, 2 + (col % 3), (style + 1) % 6)
    for (const side of [-1, 1]) part('palm', mid + side * 16, 3.4, z + 19, 0.55, 6.8, 0.55, (col + row) % 4)
  }
}
for (let i = firstNorth; i < buildings.length; i++) interior(i)
// Cut the hatch from the existing roof tiles in place. Append all new IDs after the old map.
export const roofHatches: Box[] = []
function cutHatches(panels: Part[]) {
  const roofs = panels.filter((p) => p.kind === 'roof')
  const lastFlights = panels.filter(
    (p) => p.kind === 'stairs' && p.level === buildings[p.building].floors - 2,
  )
  for (const flight of lastFlights) {
    const { x, z, w, d, style, building } = flight
    const level = flight.level + 1
    const height = storey + 0.34
    roofHatches[building] = { x, z, w, d, y: ladders[building].top - 0.17, h: 0.34 }
    part('stairs', x, level * storey + height / 2, z, w, height, d, style, level, 0, building)
    for (const tile of roofs) {
      if (tile.building !== building) continue
      const left = tile.x - 2,
        right = tile.x + 2,
        top = tile.z - 2,
        bottom = tile.z + 2
      const x0 = Math.max(left, x - w / 2),
        x1 = Math.min(right, x + w / 2)
      const z0 = Math.max(top, z - d / 2),
        z1 = Math.min(bottom, z + d / 2)
      if (x0 >= x1 || z0 >= z1) continue
      let first = true
      function keep(a: number, b: number, c: number, e: number) {
        if (b - a < 0.001 || e - c < 0.001) return
        const piece = { x: (a + b) / 2, z: (c + e) / 2, w: b - a, d: e - c }
        if (first) Object.assign(tile, piece)
        else part('roof', piece.x, tile.y, piece.z, piece.w, tile.h, piece.d, style, tile.level, 0, building)
        first = false
      }
      keep(left, x0, top, bottom)
      keep(x1, right, top, bottom)
      keep(x0, x1, top, z0)
      keep(x0, x1, z1, bottom)
    }
  }
}
cutHatches(parts)
// Use the same grove positions for instancing and sticky projectile contacts.
const treeRandom = random(470)
export const groves: (Point & { scale: number })[][] = []
// Keep the 172 trunk IDs between the original panels and tower additions.
for (let i = 0; i < 43; i++) {
  const grove = []
  for (let j = 0; j < 4; j++) {
    const inset = 5 + treeRandom() * 10
    const along = i + treeRandom()
    const x = i < 17 ? bounds.west + inset : city.west + (((along - 17) % 13) * -city.west) / 13
    let z =
      i < 17 ? bounds.north + (along * mapDepth) / 17 : i < 30 ? bounds.north + inset : bounds.south - inset
    if (riverDepth(x, z)) z -= 37
    grove.push({ x, y: ground(x, z) - 0.39, z, scale: 0.52 + treeRandom() * 1.3 })
  }
  groves.push(grove)
}

// Append trunks after all legacy panel IDs. Their collision shape, removal
// deadline and loose model now follow the same path as city palms.
for (const grove of groves)
  for (const { x, y, z, scale } of grove)
    part('pine', x, y + scale * 2, z, 0.78 * scale, 4 * scale, 0.78 * scale)

// Insert full storeys below the roof of selected towers, after the last
// saved part ID. Raising the roof and its flight keeps every existing ID.
function raiseTower(id: number, floors: number) {
  const b = buildings[id]
  const extra = floors - b.floors
  const panels = parts.filter((p) => p.building === id)
  const typical = panels.filter((p) => p.level === 1)
  const ladder = ladders[id]
  for (const p of panels) {
    if (p.kind === 'roof' || (p.kind === 'stairs' && p.level === b.floors - 1)) {
      p.level += extra
      p.y += extra * storey
    }
  }
  for (let i = 0; i < extra; i++) {
    for (const p of typical) {
      // The first new flight starts on the former top floor.
      const level = b.floors + i - Number(p.kind === 'stairs')
      const y = p.y + (level - p.level) * storey
      const panel = part(p.kind, p.x, y, p.z, p.w, p.h, p.d, p.style, level, p.side, id)
      if (ladderPanels.has(p.id)) {
        ladderPanels.add(panel.id)
        ladder.anchors.push(panel.id)
      }
    }
  }
  b.floors = floors
  ladder.top = floors * storey + 0.34
  roofHatches[id].y = ladder.top - 0.17
}

raiseTower(6, 12)
raiseTower(8, 14)
raiseTower(24, 11)
raiseTower(41, 16)
raiseTower(48, 13)
raiseTower(50, 10)

// Finish the original extension (including stairs and hatches) before
// filling the twelve formerly vacant lots, preserving all saved panel IDs.
for (const infill of [false, true]) {
  const firstExtension = buildings.length
  const firstPanel = parts.length
  for (const [col, x] of streets.slice(0, -1).entries()) {
    for (const [row, z] of avenues.slice(0, -1).entries()) {
      if (x >= -318 && z >= -255 && z < 87) continue
      const cx = x + 26.5
      const cz = z === 87 ? 111 : (z + avenues[row + 1]) / 2
      if (z === -84 || (z === 87 && x >= -159)) continue
      const vacant = (row < 2 && [3, 4, 6, 7].includes(col)) || (col < 2 && (row === 2 || row === 3))
      if (vacant !== infill) continue
      const style = (row + col * 3) % 6
      building(cx, cz, 5, z === 87 || z === -312 ? 3 : 5, 3 + ((row + col) % 4), style)
      for (const side of x === city.west ? [1] : [-1, 1])
        part('palm', cx + side * 16, 3.4, cz - 6, 0.55, 6.8, 0.55, style % 4)
    }
  }
  for (let id = firstExtension; id < buildings.length; id++) interior(id)
  cutHatches(parts.slice(firstPanel))
}

// Finish the riverside skyline after every legacy panel has been allocated.
raiseTower(65, 11)
raiseTower(71, 15)
raiseTower(76, 12)
raiseTower(86, 14)

// Retain destructible prop IDs while moving displaced street furniture onto
// dry verges. Reserve clearance for a turning carriage, not just the rails.
const furniture = parts.filter((p) => p.building < 0 && p.kind !== 'pine')
function blocked(x: number, z: number) {
  return (
    !!bridgeAt(x, z) ||
    nearRail(x, z, 1) ||
    ground(x, z) < -0.05 ||
    opening(x, z) ||
    buildings.some((b) => Math.abs(b.x - x) < b.w / 2 + 1.4 && Math.abs(b.z - z) < b.d / 2 + 1.4) ||
    ramps.some((b) => Math.abs(b.x - x) < b.w / 2 + 1 && Math.abs(b.z - z) < b.d / 2 + 1)
  )
}
const verges = sidewalks.filter((q) => !blocked(q.x, q.z) && !bridgeAt(q.x, q.z))
for (const p of furniture) {
  if (!blocked(p.x, p.z) && !touchesRoad(p.x, p.z, 0, 0, 8)) continue
  let best = Infinity,
    spot
  for (const q of verges) {
    const range = (q.x - p.x) ** 2 + (q.z - p.z) ** 2
    if (
      range >= best ||
      furniture.some((other) => Math.abs(other.x - q.x) < 2 && Math.abs(other.z - q.z) < 2)
    )
      continue
    spot = q
    best = range
  }
  if (spot) {
    p.x = spot.x
    p.z = spot.z
    p.y = p.h / 2
  }
}

// Plant the open west park and the banks in clusters, leaving daylight
// between the groves and keeping trunks off the roads and approaches.
const planting = random(410)
for (let i = 0; i < 180; i++) {
  const park = i < 60
  const x = park ? -407 + planting() * 62 : -440 + planting() * 470
  const z = park ? -232 + planting() * 122 : riverCenter(x) + (i % 2 ? 1 : -1) * (18 + planting() * 11)
  if (touchesRoad(x, z, 3, 3) || blocked(x, z) || nearRail(x, z, 3)) continue
  if (furniture.some((t) => Math.hypot(t.x - x, t.z - z) < 6)) continue
  const scale = 0.68 + planting() * 0.7
  furniture.push(part('pine', x, ground(x, z) + 2 * scale - 0.39, z, 0.78 * scale, 4 * scale, 0.78 * scale))
}

// Each end panel wraps 45 degrees around a 4 m corner. Use the bounds
// of that arc for support checks, collisions, grappling and loose pieces.
export const arcWidth = 4 * Math.SQRT1_2
export const arcDepth = 4 - (4 - 0.44) * Math.SQRT1_2
function roundCorner(p: Part, b: (typeof buildings)[number]) {
  const dx = p.x - b.x,
    dz = p.z - b.z
  if (Math.abs(dx) < b.w / 2 - 2 || Math.abs(dz) < b.d / 2 - 2) return
  if (p.kind === 'wall') {
    const horizontal = p.side % 2 === 0
    p.curve = [dx, -dz, -dx, dz][p.side] > 0 ? 1 : -1
    p.w = horizontal ? arcWidth : arcDepth
    p.d = horizontal ? arcDepth : arcWidth
    const a = 4 - arcWidth / 2,
      c = arcDepth / 2
    p.x = b.x + Math.sign(dx) * (b.w / 2 - (horizontal ? a : c))
    p.z = b.z + Math.sign(dz) * (b.d / 2 - (horizontal ? c : a))
  } else if (p.kind === 'floor' || p.kind === 'roof') {
    p.curve = 1
    p.side = dx > 0 ? (dz > 0 ? 0 : 1) : dz < 0 ? 2 : 3
  }
}

export const buildingParts = buildings.map(() => [] as Part[])
// Generate in local storeys, then translate before indexing and baking stair treads.
for (const p of parts) {
  if (p.building < 0) continue
  const b = buildings[p.building]
  if (b.radius) roundCorner(p, b)
  p.y += b.base
  buildingParts[p.building].push(p)
}
for (const [id, b] of buildings.entries()) {
  ladders[id].top += b.base
  roofHatches[id].y += b.base
}

// Rendering and collisions share the foundation under each installed floor tile.
// Keep the original slab in parts for blast distances and loose blocks.
export const installedParts = parts.map((p) => {
  if (p.kind !== 'floor' || p.level) return p
  const { base, bottom } = buildings[p.building]
  const h = base - bottom
  return { ...p, h, y: bottom + h / 2 }
})
for (const p of installedParts) indexPart(p)

// A building can still have standing wall stubs when every elevated deck is gone.
export function leveled(id: number, removed: Map<number, number>) {
  return buildingParts[id].every(
    (p) => (p.kind !== 'roof' && !(p.kind === 'floor' && p.level)) || removed.has(p.id),
  )
}

// Separate treads leave usable space under the flight and an open line of
// sight above it. They all belong to one removable stair assembly.
export const steps = 18
const treads = new Map<number, Box[]>()
for (const p of parts)
  if (p.kind === 'stairs') {
    const w = p.w / steps,
      h = p.h / steps
    treads.set(
      p.id,
      Array.from({ length: steps }, (_, i) => ({
        x: p.x - p.w / 2 + (i + 0.5) * w,
        y: p.y - p.h / 2 + (i + 0.5) * h,
        z: p.z,
        w,
        h,
        d: p.d,
      })),
    )
  }
export function stairSteps(p: Part) {
  return treads.get(p.id)!
}
