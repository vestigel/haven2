import { buildings } from './map.ts'
import { dist, position } from './math.ts'
import type { Simulation } from './simulation.ts'
import { NUKE_BLAST, type Body, type Nuke } from './state.ts'

// On the ground floor past the stairs. No map marker gives away the building.
const hideouts = buildings.filter((b) => b.d >= 16)
export function hideNuke(): Nuke {
  const b = hideouts[Math.floor(Math.random() * hideouts.length)]
  return { x: b.x + b.w / 2 - 2, y: 1, z: b.z - b.d / 2 + 2, target: 0, owner: 0, remaining: 0 }
}

export function updateNuke(s: Simulation) {
  if (!s.nuke && s.now >= s.nukeReady) s.nuke = hideNuke()
  const n = s.nuke
  if (!n) return
  if (!n.target) {
    let owner: Body | undefined
    for (const p of s.players())
      if (p.hp && dist(p, n) < 1.65) {
        owner = p
        break
      }
    if (!owner) return
    let target: Body | undefined
    for (const p of s.players()) {
      if (!p.hp || p === owner) continue
      if (!target || dist(owner, p) < dist(owner, target)) target = p
    }
    if (!target) return
    n.owner = owner.id
    n.target = target.id
    s.launchAt = s.now + 3000
  }
  const target = s.bodies.get(n.target)
  if (!target?.hp || !s.inputs.has(n.owner)) {
    s.nuke = hideNuke()
    return
  }
  Object.assign(n, position(target))
  n.remaining = Math.round(s.launchAt - s.now)
  if (n.remaining > 0) return
  s.nuke = undefined
  s.nukeReady = s.now + 90_000
  s.explode(n, NUKE_BLAST, n.owner, 2)
}
