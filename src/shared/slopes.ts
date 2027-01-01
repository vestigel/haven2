import { waterHeight, type Passage } from './water.ts'

// A fan of eight triangles joins the centre of each excavation sample to
// its neighbours. Edge midpoints keep even a single-cell passage open.
export const rim = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
  [0, -1],
]
export type Patch = { gap: Passage; floors: number[]; ceilings: number[]; pools: Passage[][] }

export function patches(
  columns: Map<number, Passage[]>,
  id: number,
  stride: number,
  grade: (dx: number, dz: number) => number,
) {
  const faces: Patch[] = columns.get(id)!.map((gap) => ({ gap, floors: [], ceilings: [], pools: [] }))
  for (const [dx, dz] of rim) {
    const ids = [id]
    if (dx) ids.push(id + dx)
    if (dz) ids.push(id + dz * stride)
    if (dx && dz) ids.push(id + dx + dz * stride)
    const gaps = ids.flatMap((i) => columns.get(i) ?? []).sort((a, b) => a.floor - b.floor)
    // Only blend spans sharing an opening. At a fork where a single shaft
    // meets two storeys keep the separate lips and close the wall between.
    for (let start = 0; start < gaps.length;) {
      let end = start
      let top = -Infinity,
        maxFloor = -Infinity,
        minCeiling = Infinity
      let floor = 0,
        ceiling = 0,
        roofs = 0
      do {
        const g = gaps[end++]
        top = Math.max(top, g.ceiling)
        maxFloor = g.floor
        floor += g.floor
        if (g.ceiling !== Infinity) {
          minCeiling = Math.min(minCeiling, g.ceiling)
          ceiling += g.ceiling
          roofs++
        }
      } while (end < gaps.length && gaps[end].floor < top)
      const count = end - start
      floor /= count
      if (roofs) ceiling /= roofs
      if (count < ids.length) {
        // Meet intact pavement exactly, or round the blind end of a bore.
        if (!roofs) floor = grade(dx, dz)
        else floor = ceiling = (floor + ceiling) / 2
      }
      const common = maxFloor < minCeiling
      for (const face of faces) {
        const g = face.gap
        if (g.floor >= top || g.ceiling <= gaps[start].floor) continue
        face.pools.push(common ? gaps.slice(start, end) : [g])
        face.floors.push(common ? floor : g.floor)
        face.ceilings.push(common && g.ceiling !== Infinity ? ceiling : g.ceiling)
      }
      start = end
    }
  }
  return faces
}

// Blend the free surface at shared edges. A closed passage's water can
// rise past its roof in this calculation, then gets clipped to the ceiling.
export function waterRim(face: Patch, now: number, i: number) {
  let sum = 0,
    count = 0
  for (const g of face.pools[i]) {
    if (g.fullAt === undefined) continue
    sum += waterHeight(g, now)
    count++
  }
  return sum / count
}

// Barycentric coordinates of the same triangles used by the renderer.
export function sample(face: Patch, dx: number, dz: number, now: number) {
  const { gap, floors, ceilings } = face
  const x = Math.abs(dx),
    z = Math.abs(dz)
  const corner = dx < 0 ? (dz < 0 ? 0 : 2) : dz < 0 ? 6 : 4
  const side = x > z ? (dx < 0 ? 1 : 5) : dz < 0 ? 7 : 3
  const middle = 1 - Math.max(x, z),
    edge = Math.abs(x - z),
    tip = Math.min(x, z)
  const floor = middle * gap.floor + edge * floors[side] + tip * floors[corner]
  const ceiling =
    gap.ceiling === Infinity
      ? Infinity
      : middle * gap.ceiling + edge * ceilings[side] + tip * ceilings[corner]
  const water =
    gap.fullAt === undefined
      ? -Infinity
      : middle * waterHeight(gap, now) + edge * waterRim(face, now, side) + tip * waterRim(face, now, corner)
  return { floor, ceiling, water: Math.min(water, ceiling) }
}
