import { clamp, type Box } from './math.ts'
import { line, tunnel, station, platformStart, tunnelStart, railAt } from './railway.ts'
export { line, tunnel, station, trackHeight } from './railway.ts'

export const entrance = { west: -198, east: -174, north: -40, south: -36, z: -38 }

// The curved bore ends at the straight platform. Index short chords locally
// for wheel, camera and terrain queries, independent of the surface crossing.
const count = Math.ceil(platformStart - tunnelStart)
export const bore = Array.from({ length: count + 1 }, (_, i) =>
  railAt(tunnelStart + (i * (platformStart - tunnelStart)) / count),
)
function cell(x: number, z: number) {
  return Math.floor(x / 12) * 1000 + Math.floor(z / 12)
}
const sections = new Map<number, number[]>()
for (let i = 0; i < count; i++) {
  const { x, z } = bore[i]
  for (const dx of [-6, 6])
    for (const dz of [-6, 6]) {
      const k = cell(x + dx, z + dz)
      if (!sections.has(k)) sections.set(k, [])
      sections.get(k)!.push(i)
    }
}
function inBore(x: number, z: number) {
  if (x >= station.west || x < -370 || z > line.south || z < -254) return false
  const group = sections.get(cell(x, z))
  if (!group) return false
  for (const i of group) {
    const a = bore[i],
      b = bore[i + 1]
    const dx = b.x - a.x,
      dz = b.z - a.z
    const t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)
    if (i === 0 && t < 0) continue
    const u = clamp(t, 0, 1)
    if ((x - a.x - u * dx) ** 2 + (z - a.z - u * dz) ** 2 <= 16) return true
  }
  return false
}
function inCut(x: number, z: number) {
  return (
    z >= line.north &&
    z <= line.south &&
    ((x >= line.west && x < tunnel.west) || (x > tunnel.east && x <= line.east))
  )
}
export function onTrack(x: number, z: number) {
  return (
    inCut(x, z) ||
    inBore(x, z) ||
    (x >= station.west && x <= tunnel.east && z >= line.north && z <= line.south)
  )
}
export function inStation(x: number, z: number) {
  return x >= station.west && x <= station.east && z >= line.north && z <= station.south
}
export function inTunnel(x: number, z: number) {
  return (
    inStation(x, z) ||
    inBore(x, z) ||
    (x >= station.east && x <= tunnel.east && z >= line.north && z <= line.south)
  )
}
export function onStairs(x: number, z: number) {
  return x >= entrance.west && x <= entrance.east && z >= entrance.north && z <= entrance.south
}
export function opening(x: number, z: number) {
  return onStairs(x, z) || inCut(x, z)
}
export function stairHeight(x: number) {
  return station.platform * clamp((entrance.east - x) / (entrance.east - entrance.west), 0, 1)
}

// Shared solid surfaces for the renderer, collision solver, aiming and camera.
// The roof is split around the stairs so the entire descent is playable.
export const subwayWalls: (Box & { color: string })[] = []
function wall(x1: number, x2: number, y1: number, y2: number, z1: number, z2: number, color = '#384554') {
  subwayWalls.push({
    x: (x1 + x2) / 2,
    y: (y1 + y2) / 2,
    z: (z1 + z2) / 2,
    w: x2 - x1,
    h: y2 - y1,
    d: z2 - z1,
    color,
  })
}
const { west, east, north, south } = entrance
const { bed } = line
const roof = tunnel.ceiling
wall(line.west, tunnel.west, bed, -0.03, line.north - 0.3, line.north)
wall(line.west, tunnel.west, bed, -0.03, line.south, line.south + 0.3)
wall(station.west, line.east, bed, -0.03, line.north - 0.3, line.north)
wall(station.east, line.east, bed, -0.03, line.south, line.south + 0.3)
wall(station.west - 0.3, station.west, bed, roof, line.south, station.south)
wall(station.east, station.east + 0.3, bed, roof, line.south, station.south)
wall(station.west, station.east, bed, roof, station.south, station.south + 0.3, '#a8b9b8')
wall(station.west, tunnel.east, roof, roof + 0.6, line.north, line.south)
wall(station.west, west, roof, roof + 0.6, line.south, station.south)
wall(east, station.east, roof, roof + 0.6, line.south, station.south)
wall(west, east, roof, roof + 0.6, line.south, north)
wall(west, east, roof, roof + 0.6, south, station.south)
wall(west, east, roof, 0, north - 0.24, north)
wall(west, east, roof, 0, south, south + 0.24)
wall(west - 0.24, west, roof, 0, north - 0.24, south + 0.24)
export const stairWalls = [
  ...[north - 0.12, south + 0.12].flatMap((z) => [
    {
      x: (west + east) / 2,
      y: (station.platform + roof) / 2,
      z,
      w: east - west,
      h: roof - station.platform,
      d: 0.24,
    },
    { x: (west + east) / 2, y: 0.4, z, w: east - west, h: 0.8, d: 0.24 },
  ]),
  { x: west - 0.12, y: 0.4, z: entrance.z, w: 0.24, h: 0.8, d: south - north + 0.48 },
]
export const shaftEnd = { x: east + 0.12, y: roof / 2, z: entrance.z, w: 0.24, h: -roof, d: south - north }

// Render the curved lining as continuous ribbons. The solver uses overlapping
// metre-long boxes for the sides and wider slabs across the ceiling.
const lining = new Map<number, Box[]>()
function solid(x: number, z: number, y: number, w: number, h: number, d: number) {
  const box = { x, y, z, w, h, d }
  const key = cell(x, z)
  if (!lining.has(key)) lining.set(key, [])
  lining.get(key)!.push(box)
}
for (let i = 0; i < count; i++) {
  const a = bore[i],
    b = bore[i + 1]
  const x = (a.x + b.x) / 2,
    z = (a.z + b.z) / 2
  for (const sign of [-1, 1]) {
    const dx = Math.cos(a.yaw) * sign,
      dz = Math.sin(a.yaw) * sign
    solid(
      x + dx * 4.2,
      z + dz * 4.2,
      (bed + roof) / 2,
      Math.abs(dz) * 1.22 + 0.34,
      roof - bed,
      Math.abs(dx) * 1.22 + 0.34,
    )
  }
  if (i % 2 === 0) solid(x, z, roof + 0.3, 9, 0.6, 9)
}
export function nearSubway(x: number, z: number, r: number): Box[] {
  const boxes: Box[] = []
  if (x < line.west - r - 1 || x > line.east + r + 1 || z < -255 - r || z > station.south + r + 1)
    return boxes
  const near = (b: Box) => Math.abs(b.x - x) <= b.w / 2 + r && Math.abs(b.z - z) <= b.d / 2 + r
  for (const b of subwayWalls) if (near(b)) boxes.push(b)
  if (x > station.west + r + 5) return boxes
  const reach = r + 4.5
  for (let u = Math.floor((x - reach) / 12); u <= Math.floor((x + reach) / 12); u++)
    for (let v = Math.floor((z - reach) / 12); v <= Math.floor((z + reach) / 12); v++) {
      const group = lining.get(u * 1000 + v)
      if (group) for (const b of group) if (near(b)) boxes.push(b)
    }
  return boxes
}
