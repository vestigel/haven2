import type { Earth } from './earth.ts'
import { bridgeAt, bridges } from './city.ts'
import type { Box } from './math.ts'
import { loop, railHeight, railPose } from './railway.ts'
import { entrance, line, stairHeight, stairWalls, station } from './subway.ts'

// Four sleepers per repairable section. Negative IDs identify structures,
// so a broken bridge can take its entire stretch of line out of service.
export const stationId = -1
export const sectionCount = Math.ceil(loop / 4)
export const sectionLength = loop / sectionCount
const supports = new Map<number, number>()
const sleepers: { x: number; z: number }[][] = []
export function undermined(id: number, earth: Earth) {
  return sleepers[id]?.some((p) => earth.passage(p.x, p.z, 0) !== undefined)
}
export type TransitHit = Box & { id: number }
const grid = new Map<number, TransitHit[]>()
function index(id: number, x: number, y: number, z: number, w: number, h: number, d: number) {
  const box = { id, x, y, z, w, h, d }
  for (let i = Math.floor((x - w / 2) / 16); i <= Math.floor((x + w / 2) / 16); i++)
    for (let j = Math.floor((z - d / 2) / 16); j <= Math.floor((z + d / 2) / 16); j++) {
      const k = i * 1000 + j
      if (!grid.has(k)) grid.set(k, [])
      grid.get(k)!.push(box)
    }
  return box
}

// Short chords follow grades and bends, keeping the two levels of the
// overpass independent. Rails are weapon targets without obstructing traffic.
for (let id = 0; id < sectionCount; id++) {
  sleepers.push([])
  for (let i = 0; i < 4; i++) {
    const p = railPose((id + (i + 0.5) / 4) * sectionLength)
    const c = Math.abs(Math.cos(p.yaw)),
      s = Math.abs(Math.sin(p.yaw))
    index(
      id,
      p.x,
      p.y + railHeight / 2,
      p.z,
      3.68 * c + s,
      railHeight + Math.abs(Math.tan(p.pitch)),
      3.68 * s + c,
    )
    const bridge = bridgeAt(p.x, p.z)
    if (bridge?.rail) supports.set(id, bridge.id)
    else if (p.y === 0) sleepers[id].push(p)
  }
}

export const bridgeBottom = -0.75
export const barriers: TransitHit[] = []
for (const { x, z, w, d, id, rail } of bridges) {
  index(id, x, bridgeBottom / 2, z, w, -bridgeBottom, d)
  const rise = rail ? 7 : 11
  for (const side of [-1, 1]) {
    const u = x + side * (w / 2 - 0.25)
    barriers.push(index(id, u, 0.54, z, 0.32, 1.08, d))
    index(id, x, -3.4, z + side * 22, w + 0.8, 6.7, 1.7)
    for (let j = -22; j < 22; j += 2) {
      const h = 0.14 + rise * (1 - ((j + 1) / 22) ** 2)
      index(id, u, h, z + j + 1, 0.6, 0.68 + (rise * Math.abs(j + 1)) / 121, 2)
      if (j % 4 === 0) index(id, u, h / 2, z + j, 0.12, h, 0.12)
    }
  }
  for (const j of [-8, 0, 8]) index(id, x, rise * (1 - (j / 22) ** 2), z + j, w, 0.36, 0.46)
}

// Central's platform, furnishings, entrance and stairs share one repair.
// Its permanent concrete shell still separates the subway from the street.
const middle = (station.west + station.east) / 2
const width = station.east - station.west
export const platform = index(
  stationId,
  middle,
  (line.bed + station.platform) / 2,
  (station.edge + station.south) / 2,
  width,
  station.platform - line.bed,
  station.south - station.edge,
)
index(stationId, entrance.east - 2, 3.6, entrance.z, 5.25, 1.1, 5.65)
for (const b of stairWalls) index(stationId, b.x, b.y, b.z, b.w, b.h, b.d)
for (const side of [-1, 1]) {
  const z = entrance.z + side * 2.12
  for (const x of [entrance.east, entrance.east - 4]) index(stationId, x, 1.92, z, 0.22, 3.84, 0.22)
  const x = middle + side * (width / 2 - 9)
  index(stationId, x, -7, station.south - 2, 0.7, 8, 0.7)
  index(stationId, x, station.platform + 0.5, station.south - 0.87, 11, 1, 0.8)
  index(stationId, middle, -8.8, side > 0 ? station.south : line.north, width, 1.6, 0.6)
}
for (let x = entrance.west + 0.5; x < entrance.east; x++) {
  const y = stairHeight(x)
  index(
    stationId,
    x,
    (y + station.platform) / 2,
    entrance.z,
    1,
    y - station.platform + 0.5,
    entrance.south - entrance.north,
  )
}

export type Damage = { until: number; owner: number; impact?: { x: number; z: number } }
export class Transit {
  broken = new Map<number, Damage>()
  revision = 0

  get stationOpen() {
    return !this.broken.has(stationId)
  }
  missing(id: number) {
    const bridge = supports.get(id)
    return this.broken.get(id) ?? (bridge === undefined ? undefined : this.broken.get(bridge))
  }
  // Keep the interval unwrapped until after testing both ends of the seam.
  gap(a: number, b = a) {
    if (!this.broken.size) return
    const end = Math.floor(Math.max(a, b) / sectionLength)
    for (let i = Math.floor(Math.min(a, b) / sectionLength); i <= end; i++) {
      const damage = this.missing(((i % sectionCount) + sectionCount) % sectionCount)
      if (damage) return damage
    }
  }
  targets(x: number, z: number, r: number, includeBroken = false) {
    const result = new Set<TransitHit>()
    for (let i = Math.floor((x - r) / 16); i <= Math.floor((x + r) / 16); i++)
      for (let j = Math.floor((z - r) / 16); j <= Math.floor((z + r) / 16); j++) {
        const group = grid.get(i * 1000 + j)
        if (group)
          for (const b of group)
            if (
              Math.abs(x - b.x) <= r + b.w / 2 &&
              Math.abs(z - b.z) <= r + b.d / 2 &&
              (includeBroken || !this.missing(b.id))
            )
              result.add(b)
      }
    return result
  }
}
