import { clamp } from './math.ts'

export const line = { west: -378, east: -64, north: -50, south: -42, z: -46, bed: -12 }
export const tunnel = { west: -334, east: -94, ceiling: -3 }
export const station = { west: -222, east: -150, south: -32, edge: -43.5, platform: -11, stop: -162 }

// Tangent circular arcs between straights. Distances are metres along the plan,
// so each axle, sleeper and tunnel section follows the same continuous curve.
type Knot = [x: number, z: number, radius: number]
type Segment = { start: number; x: number; z: number; yaw: number; curvature: number }
const segments: Segment[] = []
let length = 0
const origin = -388
let cursor = { x: origin, z: line.z }
function straight(x: number, z: number) {
  const dx = x - cursor.x,
    dz = z - cursor.z
  const span = Math.hypot(dx, dz)
  if (span < 1e-6) return
  segments.push({ start: length, ...cursor, yaw: Math.atan2(dx, -dz), curvature: 0 })
  length += span
  cursor = { x, z }
}
function bends(knots: Knot[], endX: number, endZ: number) {
  for (const [i, [x, z, radius]] of knots.entries()) {
    const [u, v] = knots[i + 1] ?? [endX, endZ]
    const yaw = Math.atan2(x - cursor.x, cursor.z - z)
    const delta = Math.atan2(u - x, z - v) - yaw
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta))
    const trim = radius * Math.tan(Math.abs(turn) / 2)
    if (trim > Math.hypot(x - cursor.x, z - cursor.z) + 1e-6)
      throw new Error(`Overlapping bends at ${x}, ${z}`)
    straight(x - trim * Math.sin(yaw), z + trim * Math.cos(yaw))
    const curvature = Math.sign(turn) / radius
    segments.push({ start: length, ...cursor, yaw, curvature })
    length += turn / curvature
    cursor = { x: x + trim * Math.sin(yaw + turn), z: z - trim * Math.cos(yaw + turn) }
  }
  straight(endX, endZ)
}

straight(tunnel.west, line.z)
export const tunnelStart = length
bends(
  [
    [-302, -46, 25],
    [-302, -106, 38],
    [-364, -166, 38],
    [-364, -220, 30],
    [-302, -248, 40],
    [-218, -175, 36],
    [-260, -110, 35],
    [-260, -46, 26],
  ],
  station.west,
  line.z,
)
export const platformStart = length
export const stationDistance = length + station.stop - station.west
straight(tunnel.east, line.z)
export const tunnelEnd = length
export const initialDistance = length + (-32 - tunnel.east)
straight(line.east, line.z)
// Beach, southern straight, market district, a crossing above the subway,
// the central towers, then two river spans around the north bank.
bends(
  [
    [26, -46, 24],
    [26, 127, 24],
    [-123, 127, 38],
    [-173, 60, 34],
    [-218, 60, 32],
    [-273, 127, 35],
    [-388, 127, 32],
    [-388, 69, 30],
    [-347, 28, 28],
    [-347, 3, 24],
    [-310, -32, 26],
    [-310, -110, 23],
    [-203, -141, 32],
    [-182, -198, 26],
    [-53, -198, 34],
    [-53, -349, 24],
    [-112, -331, 36],
    [-213, -349, 44],
    [-344, -329, 40],
    [-412, -359, 21],
    [-412, -46, 24],
  ],
  origin,
  line.z,
)
export const loop = length
export function railAt(distance: number) {
  const d = ((distance % loop) + loop) % loop
  let lo = 0,
    hi = segments.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (segments[mid].start <= d) lo = mid
    else hi = mid
  }
  const seg = segments[lo]
  const span = d - seg.start
  const half = (span * seg.curvature) / 2
  const chord = seg.curvature ? (2 * Math.sin(half)) / seg.curvature : span
  return {
    x: seg.x + chord * Math.sin(seg.yaw + half),
    z: seg.z - chord * Math.cos(seg.yaw + half),
    yaw: seg.yaw + half * 2,
  }
}

export function underground(distance: number) {
  const d = ((distance % loop) + loop) % loop
  return d >= tunnelStart && d <= tunnelEnd
}
// Only the two open cuts have a grade. Both are straight and eastbound.
export function trackHeight(x: number) {
  const t = clamp(
    Math.min((x - line.west) / (tunnel.west - line.west), (line.east - x) / (line.east - tunnel.east)),
    0,
    1,
  )
  return t ? line.bed * t * t * (3 - 2 * t) : 0
}
function bedHeight(distance: number) {
  const d = ((distance % loop) + loop) % loop
  if (d < tunnelStart) return trackHeight(origin + d)
  if (d <= tunnelEnd) return line.bed
  return trackHeight(tunnel.east + d - tunnelEnd)
}
export const railOffset = 1.21
export const railHeight = 0.275
export function railPose(distance: number, span = 1) {
  const rise = bedHeight(distance + span / 2) - bedHeight(distance - span / 2)
  return { ...railAt(distance), y: bedHeight(distance), pitch: Math.atan2(rise, span), roll: 0 }
}
export const railSamples = Array.from({ length: Math.ceil(loop) }, (_, d) => railPose(d))

// Include the train's overhang on diagonals and half a metre between samples.
const clearance = new Map<number, { x: number; z: number; w: number; d: number }[]>()
for (const r of railSamples) {
  if (r.y < -5) continue
  const c = Math.abs(Math.cos(r.yaw)),
    s = Math.abs(Math.sin(r.yaw))
  const box = { x: r.x, z: r.z, w: 1.825 * c + 5.9 * s + 0.5, d: 1.825 * s + 5.9 * c + 0.5 }
  for (let i = Math.floor((r.x - 12) / 16); i <= Math.floor((r.x + 12) / 16); i++)
    for (let j = Math.floor((r.z - 12) / 16); j <= Math.floor((r.z + 12) / 16); j++) {
      const k = i * 1000 + j
      if (!clearance.has(k)) clearance.set(k, [])
      clearance.get(k)!.push(box)
    }
}
export function nearRail(x: number, z: number, margin: number) {
  const boxes = clearance.get(Math.floor(x / 16) * 1000 + Math.floor(z / 16))
  return !!boxes?.some((b) => Math.abs(b.x - x) < b.w + margin && Math.abs(b.z - z) < b.d + margin)
}
