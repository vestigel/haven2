import { Transit } from './transit.ts'
import type { Volcano } from './volcano.ts'
import { bounds, mapWidth, riverDepth, riverLevel } from './city.ts'
import { clamp, mix, type Point } from './math.ts'
import { inTunnel, nearSubway, opening, tunnel } from './subway.ts'
import { patches, sample, type Patch } from './slopes.ts'
import { fillTime, floodCuts, waterHeight, type Passage } from './water.ts'
export type { Passage } from './water.ts'

export const EARTH_RISE_MS = 600_000
export const EARTH_LIFT_MS = 6000
export const terrainBottom = -80
export const lavaLevel = terrainBottom + 0.125

export function touchesLava(p: Point & { h: number }) {
  return p.y - p.h / 2 <= lavaLevel
}

// Use the room clock on both sides. Open cuts rise over the final six
// seconds. Covered tunnels remain escapable until the countdown hits zero.
export function earthLift(now: number, deadline: number) {
  return clamp(1 - (deadline - now) / EARTH_LIFT_MS, 0, 1)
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
export const terrain = createTerrain([])

// One column per two-metre mesh square. Store just the removed vertical
// intervals, bottom first. Infinity means the street itself has been opened.
export const stride = mapWidth / 2
export function column(x: number, z: number) {
  if (x < bounds.west || x >= bounds.east || z < bounds.north || z >= bounds.south) return -1
  return Math.floor((z - bounds.north) / 2) * stride + Math.floor((x - bounds.west) / 2)
}
export const west = (id: number) => bounds.west + (id % stride) * 2
export const north = (id: number) => bounds.north + Math.floor(id / stride) * 2

export function terrainHeight(x: number, z: number, earth?: Earth) {
  return earth?.passage(x, z, 0)?.floor ?? terrain.height(x, z) - riverDepth(x, z)
}

export class Earth {
  transit = new Transit()
  volcanoes: Volcano[] = []
  columns = new Map<number, Passage[]>()
  changed = new Set<number>()
  now = 0
  lift = 0
  private surfaces = new Map<number, Patch[]>()

  private invalidate(id: number) {
    this.changed.add(id)
    for (let j = -stride; j <= stride; j += stride)
      for (let i = -1; i <= 1; i++) this.surfaces.delete(id + i + j)
  }

  patches(id: number) {
    let faces = this.surfaces.get(id)
    if (!faces) {
      const x = west(id) + 1,
        z = north(id) + 1
      // Midpoints on an uncut edge lie on the original street triangle.
      faces = patches(this.columns, id, stride, (dx, dz) => {
        if (dx && dz) return terrainHeight(x + dx, z + dz)
        return (terrainHeight(x + dx + dz, z + dz + dx) + terrainHeight(x + dx - dz, z + dz - dx)) / 2
      })
      this.surfaces.set(id, faces)
    }
    return faces
  }

  openFloor(id: number) {
    const top = this.columns.get(id)?.at(-1)
    if (top?.ceiling === Infinity)
      return this.lift ? mix(top.floor, terrainHeight(west(id) + 1, north(id) + 1), this.lift) : top.floor
  }

  // Also return the next supporting floor when the sample is just inside
  // solid earth, so a falling body or ray crossing the boundary still hits it.
  passage(x: number, z: number, y: number) {
    if (!this.columns.size) return
    const id = column(x, z)
    if (!this.columns.has(id)) return
    const dx = x - west(id) - 1,
      dz = z - north(id) - 1
    for (const face of this.patches(id)) {
      const gap = sample(face, dx, dz, this.now)
      if (y >= gap.ceiling) continue
      if (this.lift && gap.ceiling === Infinity) gap.floor = mix(gap.floor, terrainHeight(x, z), this.lift)
      return gap
    }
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
    let waterDepth = 0
    while (end < gaps.length && gaps[end].floor <= ceiling) {
      const gap = gaps[end++]
      if (gap.floor <= floor && gap.ceiling >= ceiling) return false
      // Keep the existing volume when a cut deepens a pool or removes
      // its roof. Newly exposed space still takes time to fill.
      if (gap.fullAt !== undefined)
        waterDepth += Math.min(gap.ceiling, waterHeight(gap, this.now)) - gap.floor
      floor = Math.min(gap.floor, floor)
      ceiling = Math.max(gap.ceiling, ceiling)
    }
    const fullAt = waterDepth > 0 ? fillTime(floor + waterDepth, this.now) : undefined
    gaps.splice(i, end - i, { floor, ceiling, fullAt })
    this.columns.set(id, gaps)
    this.invalidate(id)
    return true
  }

  dig(at: Point, radius: number) {
    if (at.y >= radius || (at.y < tunnel.ceiling && inTunnel(at.x, at.z)) || opening(at.x, at.z)) return false
    const cuts: number[] = []
    const startX = 2 * Math.floor((at.x - radius) / 2) + 1
    const startZ = 2 * Math.floor((at.z - radius) / 2) + 1
    // Sample at cell centers. Leave the outer cliff face and subway lining intact.
    for (let z = Math.max(bounds.north + 3, startZ); z < Math.min(bounds.south - 2, at.z + radius); z += 2)
      for (let x = Math.max(bounds.west + 3, startX); x < Math.min(bounds.east - 2, at.x + radius); x += 2) {
        const square = radius ** 2 - (x - at.x) ** 2 - (z - at.z) ** 2
        if (square <= 0 || opening(x, z)) continue
        const reach = Math.sqrt(square)
        // At the sloped river bank, open the surface if any corner breaks through.
        const grade = Math.min(
          terrainHeight(x - 1, z - 1),
          terrainHeight(x - 1, z + 1),
          terrainHeight(x + 1, z - 1),
          terrainHeight(x + 1, z + 1),
        )
        // Taper surface impacts into the street with the original crater
        // falloff. Buried cuts retain spherical reach in every direction.
        const bowl = (square * square) / radius ** 3
        const depth = mix(bowl, reach, smooth((grade - at.y) / (0.5 * radius)))
        const lining = inTunnel(x, z) || nearSubway(x, z, 1).length
        const floor = Math.max(
          lining ? Math.ceil(tunnel.ceiling + 0.6) : terrainBottom,
          Math.round((at.y - depth) * 16) / 16,
        )
        let ceiling = Math.round((at.y + reach) * 16) / 16
        if (floor >= grade || floor >= ceiling) continue
        if (ceiling >= grade) ceiling = Infinity
        const id = column(x, z)
        if (this.cut(id, floor, ceiling)) cuts.push(id)
      }
    if (cuts.length) floodCuts(this.columns, cuts, this.changed, this.now, terrainHeight)
    return !!cuts.length
  }

  // The low 32 bits retain the original whole-metre column format. Two
  // extra nibbles preserve sixteenths of a metre on shallow slopes. Send
  // flood deadlines sparsely as pairs of span index and room time.
  encode(ids: Iterable<number> = this.columns.keys(), water: number[] = []) {
    const data: number[] = []
    for (const id of ids)
      for (const gap of this.columns.get(id)!) {
        const bottom = -gap.floor * 16,
          top = gap.ceiling === Infinity ? 0 : -gap.ceiling * 16
        const fractions = (bottom & 15) * 16 + (top & 15)
        if (gap.fullAt !== undefined) water.push(data.length, gap.fullAt)
        data.push(fractions * 2 ** 32 + ((id << 14) | ((bottom >> 4) << 7) | (top >> 4)))
      }
    return data
  }

  apply(data: number[], water?: number[]) {
    let last = -1,
      j = 0
    for (const [i, value] of data.entries()) {
      const id = value >>> 14
      if (id !== last) {
        this.columns.set(id, [])
        this.invalidate(id)
        last = id
      }
      const fractions = Math.floor(value / 2 ** 32)
      const floor = -((value >>> 7) & 127) - (fractions >> 4) / 16
      const ceiling = -(value & 127) - (fractions & 15) / 16 || Infinity
      let fullAt
      if (water && water[j] === i) {
        fullAt = water[j + 1]
        j += 2
      }
      this.columns.get(id)!.push({ floor, ceiling, fullAt })
    }
    // Before timed flooding, saved rooms had already filled every connected span.
    if (!water && data.length)
      floodCuts(this.columns, this.columns.keys(), this.changed, this.now - EARTH_RISE_MS, terrainHeight)
  }
}

// A solid layer can separate pools with different levels in the same column.
export function waterLevel(earth: Earth, x: number, z: number, y: number) {
  if (inTunnel(x, z) || opening(x, z)) return -Infinity
  const gap = earth.passage(x, z, y)
  if (gap) return y >= gap.floor ? gap.water : -Infinity
  const bed = terrainHeight(x, z)
  return bed < riverLevel && y >= bed ? riverLevel : -Infinity
}

export function underwater(earth: Earth, p: Point) {
  return p.y < riverLevel && p.y < waterLevel(earth, p.x, p.z, p.y)
}

export function wadingFloor(x: number, z: number, earth: Earth, floor: number, height = 1.88) {
  if (floor >= riverLevel - 1) return floor
  const level = waterLevel(earth, x, z, floor)
  const ceiling = earth.passage(x, z, floor)?.ceiling ?? Infinity
  return Math.max(floor, Math.min(level - 1, ceiling - height))
}
