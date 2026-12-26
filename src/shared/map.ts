import {
  inStation,
  inTunnel,
  line,
  onStairs,
  onTrack,
  opening,
  stairHeight,
  station,
  trackHeight,
  tunnel,
} from './subway.ts'
import { clamp, random, type Box, type Point } from './math.ts'
export { inTunnel } from './subway.ts'

export const originalStreets = [-159, -106, -53, 0],
  westStreets = [-318, -265, -212],
  legacyStreets = [...westStreets, ...originalStreets],
  streets = [-424, -371, ...legacyStreets],
  originalAvenues = [-84, -25, 32, 87],
  northAvenues = [-255, -198, -141],
  avenues = [-369, -312, ...northAvenues, ...originalAvenues]
export const bounds = { west: -630, east: 52, north: -514, south: 240 }
export const mapWidth = bounds.east - bounds.west,
  mapDepth = bounds.south - bounds.north
export const coast = bounds.east
// Ocean Drive forms the eastern leg of a circuit through the outer fields.
export const circuit = { west: -574, north: -456, east: 0, south: 184, radius: 44 }
export const city = { west: streets[0], east: streets.at(-1)!, north: avenues[0], south: avenues.at(-1)! }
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
export const maxCraterDepth = 24
export type Crater = Point & { radius: number; until: number }
export function nearCrater(p: Point, craters: Crater[]) {
  // Include the farthest wheel contact on either side of the body center.
  return craters.some((c) => Math.abs(p.x - c.x) < c.radius + 2 && Math.abs(p.z - c.z) < c.radius + 2)
}
const smooth = (x: number) => {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}
export function ground(x: number, z: number, craters: Crater[] = [], inside = false) {
  if (onStairs(x, z)) return stairHeight(x)
  if (inside && inStation(x, z) && z >= station.edge) return station.platform
  if (onTrack(x, z) && (inside || opening(x, z))) return trackHeight(x)
  return terrainHeight(x, z, craters)
}
export function terrainHeight(x: number, z: number, craters: Crater[] = []) {
  // Long, overlapping ridges blend into the flat town and the beach.
  const fields =
    1 - (1 - smooth(Math.max(z - 100, city.north - 16 - z) / 84)) * (1 - smooth((city.west - 72 - x) / 94))
  let h = 0
  if (fields > 0) {
    // Carry the outer ridges with the expanded grid, keeping Ocean Drive fixed.
    const u = x + 106 * smooth((-x - 159) / 265)
    const v = z + 114 * smooth((-z - 84) / 285)
    h =
      fields *
      (14 +
        8 * Math.cos(u * 0.022 + v * 0.009) +
        8 * Math.cos((Math.hypot(v, 24) - 174) * 0.036 + u * 0.012) +
        4 * Math.sin(u * 0.013 - v * 0.018))
  }
  h *= 1 - smooth((x + 46) / 81)
  h -= smooth((x - 30) / 20) * 0.78
  // Leave a stable lip beneath the guardrail, even after a blast at the edge.
  const edge = Math.min(x - bounds.west, bounds.east - x, z - bounds.north, bounds.south - z)
  // The nuclear footprint reaches the full depth even on high ground.
  let excavation = 0
  for (const c of craters) {
    if (Math.abs(x - c.x) > c.radius || Math.abs(z - c.z) > c.radius) continue
    const t = ((x - c.x) ** 2 + (z - c.z) ** 2) / c.radius ** 2
    if (t < 1) excavation += Math.min(maxCraterDepth, c.radius * 0.96) * (1 - t) ** 2
  }
  if (excavation) h -= Math.min(maxCraterDepth, excavation) * smooth((edge - 1) / 4)
  // Protect the lining, including the lips of the open cuts, from stacked blasts.
  if (x >= line.west - 2 && x <= line.east + 2 && z >= line.north - 2 && z <= station.south + 2) {
    if (inTunnel(x, z)) return Math.max(tunnel.ceiling + 0.6, h)
    if (z >= line.north - 1 && z <= line.south + 1) return 0
  }
  return h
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
  if (p.x < city.west - 12) return 'Cliffside'
  if (p.z < city.north - 14) return 'North Hills'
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
export const buildings: { x: number; z: number; w: number; d: number; floors: number; style: number }[] = []
function building(x: number, z: number, nx: number, nz: number, floors: number, style: number) {
  const id = buildings.length,
    w = nx * 4,
    d = nz * 4
  buildings.push({ x, z, w, d, floors, style })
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
          part('floor', x + w / 2, deck - 0.1, z + d / 2, w, 0.2, d, b.style, level, 0, id)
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
  for (const [col, x] of legacyStreets.entries()) {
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
// Cut the hatch from the existing roof tiles in place. The original tile only
// shrinks, so its grid cells still cover it. Append all new IDs after the old map.
function roofAccess(added: Part[]) {
  const roofs = added.filter((p) => p.kind === 'roof')
  const lastFlights = added.filter((p) => p.kind === 'stairs' && p.level === buildings[p.building].floors - 2)
  for (const flight of lastFlights) {
    const { x, z, w, d, style, building } = flight
    const level = flight.level + 1
    const height = storey + 0.34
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
roofAccess(parts)

// Append two rows and two columns without renumbering any saved building,
// stair or roof panel. Leave room for the shops on the old northern edge.
const firstExpansion = buildings.length
const firstPanel = parts.length
for (const [row, z] of avenues.entries()) {
  for (const [col, x] of streets.entries()) {
    if (z >= northAvenues[0] && x >= legacyStreets[0]) continue
    part('signal', x - 8.6, 3, z + 8.8, 0.35, 6, 0.35)
    if (z === city.south) continue
    part('light', x + 8.5, 3.3, z + 32, 0.28, 6.6, 0.28)
    if (x === city.east) continue
    const mid = x + 26.5
    const shops = row === 1 && x >= legacyStreets[0]
    const style = (row + col * 2) % 6
    building(mid, z + (shops ? 22 : 28), 5 + (col % 2), shops ? 4 : 6, 3 + ((row * 3 + col) % 5), style)
    for (const side of [-1, 1]) part('palm', mid + side * 16, 3.4, z + 19, 0.55, 6.8, 0.55, style % 4)
  }
}
for (let i = firstExpansion; i < buildings.length; i++) interior(i)
roofAccess(parts.slice(firstPanel))

export const buildingParts = buildings.map(() => [] as Part[])
for (const p of parts) if (p.building >= 0) buildingParts[p.building].push(p)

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

// Closed loop. Each carriage samples the same path at its own distance.
const radius = 24,
  west = line.west - 10,
  origin = -388,
  width = 2 - west,
  length = 125,
  curve = (radius * Math.PI) / 2
export const stationDistance = station.stop - origin
export const initialDistance = -32 - origin
export const loop = 2 * (width + length) + 4 * curve
export function railAt(distance: number) {
  // Keep the original distance at Central Station for saved trains.
  let t = (((distance + origin - west) % loop) + loop) % loop
  const arc = (x: number, z: number, a: number) => ({
    x: x + Math.sin(a) * radius,
    z: z - Math.cos(a) * radius,
    yaw: a + Math.PI / 2,
  })
  if (t < width) return { x: west + t, z: line.z, yaw: Math.PI / 2 }
  if ((t -= width) < curve) return arc(2, -22, t / radius)
  if ((t -= curve) < length) return { x: 26, z: -22 + t, yaw: Math.PI }
  if ((t -= length) < curve) return arc(2, 103, t / radius + Math.PI / 2)
  if ((t -= curve) < width) return { x: 2 - t, z: 127, yaw: -Math.PI / 2 }
  if ((t -= width) < curve) return arc(west, 103, t / radius + Math.PI)
  if ((t -= curve) < length) return { x: west - radius, z: 103 - t, yaw: 0 }
  return arc(west, -22, (t - length) / radius + Math.PI * 1.5)
}

// Measure the rail bed along and across the line. Passing through the tunnel
// samples its floor, never the city above the track.
export const railOffset = 1.21
export function railPose(distance: number, span = 1) {
  const r = railAt(distance)
  const before = railAt(distance - span / 2),
    after = railAt(distance + span / 2)
  const dx = Math.cos(r.yaw) * railOffset,
    dz = Math.sin(r.yaw) * railOffset
  const left = ground(r.x - dx, r.z - dz, [], true)
  const right = ground(r.x + dx, r.z + dz, [], true)
  const rise = ground(after.x, after.z, [], true) - ground(before.x, before.z, [], true)
  return {
    ...r,
    y: (left + right) / 2,
    pitch: Math.atan2(rise, span),
    roll: Math.atan2(right - left, 2 * railOffset),
  }
}

// Generate grove positions deterministically for the server and clients.
const treeRandom = random(470)
export const groves: (Point & { scale: number })[][] = []
// Keep trunks clear of the outer road and the railway.
for (let i = 0; i < 60; i++) {
  const cx = bounds.west + 26 + treeRandom() * (mapWidth - 76)
  const cz = bounds.north + 26 + treeRandom() * (mapDepth - 52)
  const grove = []
  for (let j = 0; j < 11; j++) {
    const x = cx + (treeRandom() - 0.5) * 46,
      z = cz + (treeRandom() - 0.5) * 46
    if (x > city.west - 104 && z > city.north - 22 && z < 141) continue
    if (Math.abs(x - city.west) < 14 || (x < city.west && Math.abs(z - city.north) < 14)) continue
    const dx = Math.max(circuit.west - x, x - circuit.east) + circuit.radius
    const dz = Math.max(circuit.north - z, z - circuit.south) + circuit.radius
    if (Math.abs(Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) - circuit.radius) < 14) continue
    grove.push({ x, y: ground(x, z) - 0.39, z, scale: 0.52 + treeRandom() * 1.3 })
  }
  if (grove.length) groves.push(grove)
}

// Append scaled trunks to the same spatial index and repair timers as palms.
for (const grove of groves)
  for (const { x, y, z, scale } of grove)
    part('pine', x, y + scale * 2, z, 0.78 * scale, 4 * scale, 0.78 * scale)
