import { city, nearScenery, sidewalks, ground, nearby, wedges } from './map.ts'
import { dist, type Point } from './math.ts'
import { nearRail } from './railway.ts'
import { opening } from './subway.ts'
import { footprint } from './volcano.ts'
import type { SceneState } from './state.ts'

export function clearSite(p: Point, radius: number) {
  if (
    nearRail(p.x, p.z, radius) ||
    p.y < 0 ||
    opening(p.x, p.z) ||
    nearScenery(p.x, p.z, radius).some((w) => w.y + w.h / 2 > 0)
  )
    return false
  if (nearby(p.x, p.z, radius, p.y, radius).size) return false
  if (wedges.some((r) => Math.abs(p.x - r.x) < r.w / 2 + radius && Math.abs(p.z - r.z) < r.d / 2 + radius))
    return false
  return true
}

export function clear(s: SceneState, p: Point, radius: number) {
  if (s.earth.volcanoes.some((v) => footprint(v, { ...p, w: 2 * radius, d: 2 * radius }))) return false
  if (!clearSite(p, radius) || ground(p.x, p.z, s.earth) < 0) return false
  if (s.earth.lowest(p.x, p.z, 2 * radius, 2 * radius, 0) < 0) return false
  for (const b of s.bodies.values()) {
    if (Math.abs(b.x - p.x) < 12 && dist(b, p) < radius + Math.max(b.w, b.d) * 0.6) return false
  }
  return true
}

// Spread starts across city sidewalks, clear of junctions and the tracks.
const starts = sidewalks
  .filter(
    ({ x, z }) =>
      x >= city.west &&
      x <= city.east &&
      z >= city.north &&
      z <= city.south &&
      !nearRail(x, z, 2) &&
      !opening(x, z) &&
      ground(x, z) >= 0,
  )
  .map(({ x, z }) => ({ x, z, y: ground(x, z) + 0.94 }))

export function playerSpawn(s: SceneState, previous?: Point) {
  const first = Math.floor(Math.random() * starts.length)
  for (let i = 0; i < starts.length; i++) {
    const p = starts[(first + i) % starts.length]
    if ((!previous || dist(p, previous) > 35) && clear(s, p, 1.2)) return p
  }
  // Fall back to terrain height if every candidate has been obstructed.
  const { x, z } = starts[first]
  return { x, z, y: ground(x, z, s.earth) + 0.94 }
}
