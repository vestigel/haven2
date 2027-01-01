import { bounds, mapWidth, mapDepth, riverCenter, riverLevel } from './city.ts'
import { opening } from './subway.ts'

// Follow the edges of the two-metre terrain triangles from the head of the
// river. A dry saddle separates pools even when both are below water level.
const stride = mapWidth / 2 + 1
const source = Math.round((riverCenter(bounds.west) - bounds.north) / 2) * stride
export function floodRiver(height: (index: number) => number) {
  const size = stride * (mapDepth / 2 + 1)
  const wet = new Uint8Array(size)
  const queue: number[] = []
  function visit(i: number) {
    if (wet[i] || height(i) >= riverLevel) return
    const x = bounds.west + (i % stride) * 2,
      z = bounds.north + Math.floor(i / stride) * 2
    if (opening(x, z)) return
    wet[i] = 1
    queue.push(i)
  }
  visit(source)
  for (const i of queue) {
    const left = i % stride > 0,
      right = i % stride < stride - 1
    if (left) visit(i - 1)
    if (right) visit(i + 1)
    if (i >= stride) {
      visit(i - stride)
      if (right) visit(i - stride + 1)
    }
    if (i + stride < size) {
      visit(i + stride)
      if (left) visit(i + stride - 1)
    }
  }
  return wet
}

// Store the time the water would reach river level, even in a low tunnel.
// A single timestamp lets clients animate the rise without per-tick deltas.
const riseMs = 400 // milliseconds per vertical metre
const travelMs = 150 // time to cross one two-metre column
export type Passage = { floor: number; ceiling: number; fullAt?: number }

export function fillTime(level: number, now: number) {
  return now + (riverLevel - level) * riseMs
}

export function waterHeight(gap: Passage, now: number) {
  if (gap.fullAt === undefined) return -Infinity
  return Math.max(gap.floor, Math.min(riverLevel, riverLevel + (now - gap.fullAt) / riseMs))
}

let riverMask: Uint8Array | undefined
function riverbed(id: number, height: (x: number, z: number) => number) {
  riverMask ??= floodRiver((i) =>
    height(bounds.west + (i % stride) * 2, bounds.north + Math.floor(i / stride) * 2),
  )
  const i = id + Math.floor(id / (stride - 1))
  return riverMask[i] || riverMask[i + 1] || riverMask[i + stride] || riverMask[i + stride + 1]
}

// Digging only opens new routes. Start at changed columns and their wet
// neighbours, then propagate earlier arrivals until no route improves.
export function floodCuts(
  columns: Map<number, Passage[]>,
  cuts: Iterable<number>,
  changed: Set<number>,
  now: number,
  height: (x: number, z: number) => number,
) {
  const offsets = [-1, 1, 1 - stride, stride - 1]
  const queue = new Set<number>()
  for (const id of cuts) {
    const top = columns.get(id)!.at(-1)!
    if (top.ceiling === Infinity && top.floor < riverLevel && riverbed(id, height)) {
      // A cut directly under the existing river keeps its free surface.
      top.fullAt = Math.min(top.fullAt ?? now, now)
    }
    for (const d of offsets) if (columns.get(id + d)?.some((g) => g.fullAt !== undefined)) queue.add(id + d)
    queue.add(id)
  }
  for (const id of queue) {
    queue.delete(id)
    for (const from of columns.get(id)!) {
      if (from.fullAt === undefined) continue
      for (const d of offsets) {
        const next = id + d
        const gaps = columns.get(next)
        if (!gaps) continue
        for (const to of gaps) {
          const sill = Math.max(from.floor, to.floor)
          if (sill >= Math.min(riverLevel, from.ceiling, to.ceiling)) continue
          // Wait for the upstream pool to clear the sill. A new connection
          // to an old pool cannot start spilling before the current cut.
          const spill = Math.max(now, from.fullAt - (riverLevel - sill) * riseMs)
          const fullAt = fillTime(to.floor, spill + travelMs)
          if (to.fullAt !== undefined && to.fullAt <= fullAt) continue
          to.fullAt = fullAt
          changed.add(next)
          queue.add(next)
        }
      }
    }
  }
}
