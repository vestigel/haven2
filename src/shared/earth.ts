import { Transit } from './transit.ts'
import { bounds, mapWidth, riverDepth, riverLevel } from './city.ts'
import { clamp, type Point } from './math.ts'
import { inTunnel, nearSubway, opening, tunnel } from './subway.ts'
import { floodRiver } from './water.ts'

export const EARTH_RISE_MS = 600_000
export const terrainBottom = -80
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
export const terrain = createTerrain([])

// One column per two-metre mesh square. Store just the removed vertical
// intervals, bottom first. Infinity means the street itself has been opened.
export type Passage = { floor: number; ceiling: number }
export const stride = mapWidth / 2
export function column(x: number, z: number) {
  if (x < bounds.west || x >= bounds.east || z < bounds.north || z >= bounds.south) return -1
  return Math.floor((z - bounds.north) / 2) * stride + Math.floor((x - bounds.west) / 2)
}
export const west = (id: number) => bounds.west + (id % stride) * 2
export const north = (id: number) => bounds.north + Math.floor(id / stride) * 2

export function terrainHeight(x: number, z: number, earth?: Earth) {
  return earth?.openFloor(column(x, z)) ?? terrain.height(x, z) - riverDepth(x, z)
}

export class Earth {
  transit = new Transit()
  columns = new Map<number, Passage[]>()
  changed = new Set<number>()
  private water?: Set<Passage>

  openFloor(id: number) {
    const top = this.columns.get(id)?.at(-1)
    if (top?.ceiling === Infinity) return top.floor
  }

  // Also return the next supporting floor when the sample is just inside
  // solid earth, so a falling body or ray crossing the boundary still hits it.
  passage(x: number, z: number, y: number) {
    const gaps = this.columns.get(column(x, z))
    if (gaps) for (const gap of gaps) if (y < gap.ceiling) return gap
  }

  covered(p: Point) {
    const gap = this.passage(p.x, p.z, p.y)
    return !!gap && gap.floor <= p.y && gap.ceiling !== Infinity
  }

  lowest(x: number, z: number, w: number, d: number, base: number) {
    if (!this.columns.size) return base
    for (let u = 2 * Math.floor((x - w / 2) / 2); u < x + w / 2; u += 2)
      for (let v = 2 * Math.floor((z - d / 2) / 2); v < z + d / 2; v += 2)
        base = Math.min(base, this.openFloor(column(u, v)) ?? base)
    return base
  }

  private cut(id: number, floor: number, ceiling: number) {
    const gaps = this.columns.get(id) ?? []
    let i = 0
    while (i < gaps.length && gaps[i].ceiling < floor) i++
    let end = i
    while (end < gaps.length && gaps[end].floor <= ceiling) {
      const gap = gaps[end++]
      if (gap.floor <= floor && gap.ceiling >= ceiling) return false
      floor = Math.min(gap.floor, floor)
      ceiling = Math.max(gap.ceiling, ceiling)
    }
    gaps.splice(i, end - i, { floor, ceiling })
    this.columns.set(id, gaps)
    this.changed.add(id)
    this.water = undefined
    return true
  }

  dig(at: Point, radius: number) {
    if (at.y >= radius || (at.y < tunnel.ceiling && inTunnel(at.x, at.z)) || opening(at.x, at.z)) return false
    let changed = false
    const startX = 2 * Math.floor((at.x - radius) / 2) + 1
    const startZ = 2 * Math.floor((at.z - radius) / 2) + 1
    // Sample at cell centers. Leave the outer cliff face and subway lining intact.
    for (let z = Math.max(bounds.north + 3, startZ); z < Math.min(bounds.south - 2, at.z + radius); z += 2)
      for (let x = Math.max(bounds.west + 3, startX); x < Math.min(bounds.east - 2, at.x + radius); x += 2) {
        const square = radius ** 2 - (x - at.x) ** 2 - (z - at.z) ** 2
        if (square <= 0 || opening(x, z)) continue
        const reach = Math.sqrt(square)
        const lining = inTunnel(x, z) || nearSubway(x, z, 1).length
        const floor = Math.max(
          lining ? Math.ceil(tunnel.ceiling + 0.6) : terrainBottom,
          Math.round(at.y - reach),
        )
        let ceiling = Math.round(at.y + reach)
        if (floor >= ceiling) continue
        // At the sloped river bank, cut all the way through the surface if
        // any corner breaks through. The four rim vertices stay in place.
        const grade = Math.min(
          terrainHeight(x - 1, z - 1),
          terrainHeight(x - 1, z + 1),
          terrainHeight(x + 1, z - 1),
          terrainHeight(x + 1, z + 1),
        )
        if (floor >= grade) continue
        if (ceiling >= grade) ceiling = Infinity
        if (this.cut(column(x, z), floor, ceiling)) changed = true
      }
    return changed
  }

  // Pack each span into one integer. Seven bits per depth cover 0..80 m.
  // Deltas replace entire changed columns, including merges of old spans.
  encode(ids: Iterable<number> = this.columns.keys()) {
    const data: number[] = []
    for (const id of ids)
      for (const gap of this.columns.get(id)!)
        data.push((id << 14) | (-gap.floor << 7) | (gap.ceiling === Infinity ? 0 : -gap.ceiling))
    return data
  }

  apply(data: number[]) {
    let last = -1
    for (const value of data) {
      const id = value >>> 14
      if (id !== last) {
        this.columns.set(id, [])
        this.changed.add(id)
        last = id
      }
      this.columns.get(id)!.push({ floor: -((value >>> 7) & 127), ceiling: -(value & 127) || Infinity })
    }
    this.water = undefined
  }

  flooded(gap: Passage) {
    this.water ??= floodPassages(this.columns)
    return this.water.has(gap)
  }
}

// The natural river never shrinks between rises. Seed only openings that
// touch its connected bed, never passages running underneath intact soil.
let source: Uint8Array | undefined
function floodPassages(columns: Map<number, Passage[]>) {
  const wet = new Set<Passage>()
  const queue: [number, Passage][] = []
  const width = stride + 1
  source ??= floodRiver((i) =>
    terrainHeight(bounds.west + (i % width) * 2, bounds.north + Math.floor(i / width) * 2),
  )
  for (const [id, gaps] of columns) {
    const top = gaps.at(-1)!
    if (top.ceiling !== Infinity || top.floor >= riverLevel) continue
    const i = id + Math.floor(id / stride)
    if (source[i] || source[i + 1] || source[i + width] || source[i + width + 1]) {
      wet.add(top)
      queue.push([id, top])
    }
  }
  // Water can pass a submerged sill in either direction, but can't cross a
  // solid partition or spill over a saddle above the river waterline.
  for (const [id, from] of queue)
    for (const next of [id - 1, id + 1, id - stride, id + stride]) {
      const gaps = columns.get(next)
      if (!gaps) continue
      for (const gap of gaps) {
        if (
          wet.has(gap) ||
          Math.max(from.floor, gap.floor) >= Math.min(riverLevel, from.ceiling, gap.ceiling)
        )
          continue
        wet.add(gap)
        queue.push([next, gap])
      }
    }
  return wet
}

export function underwater(earth: Earth, p: Point) {
  if (p.y >= riverLevel || inTunnel(p.x, p.z) || opening(p.x, p.z)) return false
  const gap = earth.passage(p.x, p.z, p.y)
  return gap ? p.y >= gap.floor && earth.flooded(gap) : terrainHeight(p.x, p.z) <= p.y
}

export function wadingFloor(x: number, z: number, earth: Earth, floor: number, height = 1.88) {
  if (floor >= riverLevel - 1 || inTunnel(x, z) || opening(x, z)) return floor
  const gap = earth.passage(x, z, floor)
  if (!gap) return terrainHeight(x, z) < riverLevel ? riverLevel - 1 : floor
  if (!earth.flooded(gap)) return floor
  return Math.max(floor, Math.min(riverLevel - 1, gap.ceiling - height))
}
