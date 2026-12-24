import { avenues, circuit, city, ground, nearby, nearbyPines, streets, wedges } from './map.ts'
import { dist, type Point } from './math.ts'
import { nearSubway, opening } from './subway.ts'
import type { SceneState } from './state.ts'

export function clear(s: SceneState, p: Point, radius: number) {
  if (opening(p.x, p.z) || nearSubway(p.x, p.z, radius).some((w) => w.y + w.h / 2 > 0)) return false
  if (nearby(p.x, p.z, radius, p.y, radius).size) return false
  if (nearbyPines(p.x, p.z).some((t) => Math.hypot(t.x - p.x, t.z - p.z) < radius + t.w)) return false
  if (wedges.some((r) => Math.abs(p.x - r.x) < r.w / 2 + radius && Math.abs(p.z - r.z) < r.d / 2 + radius))
    return false
  if (s.craters.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < c.radius + radius)) return false
  for (const b of s.bodies.values()) {
    if (Math.abs(b.x - p.x) < 12 && dist(b, p) < radius + Math.max(b.w, b.d) * 0.6) return false
  }
  return true
}

// Spread starts across sidewalks, country roads and the coast. Keep away
// from junctions and the train even when a carriage isn't in sight yet.
const starts: Point[] = []
function candidate(x: number, z: number) {
  starts.push({ x, z, y: ground(x, z) + 0.94 })
}
for (const x of streets)
  for (let z = city.north + 13; z < city.south; z += 4) {
    if (avenues.some((a) => Math.abs(a - z) < 12) || Math.abs(z + 46) < 8) continue
    candidate(x - 10, z)
    candidate(x + 10, z)
  }
for (let x = circuit.west + 55; x < circuit.east - 55; x += 9) {
  candidate(x, circuit.north - 11)
  candidate(x, circuit.south + 11)
}
for (let z = circuit.north + 55; z < circuit.south - 55; z += 10) {
  candidate(circuit.west - 11, z)
  if (z < city.north - 15 || z > city.south + 55) candidate(circuit.east + 11, z)
}

export function playerSpawn(s: SceneState, previous?: Point) {
  const first = Math.floor(Math.random() * starts.length)
  for (let i = 0; i < starts.length; i++) {
    const p = starts[(first + i) % starts.length]
    if ((!previous || dist(p, previous) > 35) && clear(s, p, 1.2)) return p
  }
  // Fall back to terrain height if every candidate has been obstructed.
  const { x, z } = starts[first]
  return { x, z, y: ground(x, z, s.craters) + 0.94 }
}
