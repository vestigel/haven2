import { buildings } from './map.ts'
import { dist, position } from './math.ts'
import type { Simulation } from './simulation.ts'
import { clear } from './spawn.ts'
import { NUKE_BLAST, NUKE_RESPAWN, type Body, type Nuke } from './state.ts'

// On the ground floor past the stairs. No map marker gives away the building.
const hideouts = buildings
  .filter((b) => b.d >= 16)
  .map((b, id) => ({ id, x: b.x + b.w / 2 - 2, y: 1, z: b.z - b.d / 2 + 2 }))
const pickupRadius = 1.65

export function hideNuke(s: Simulation): Nuke {
  const last = s.usedNukeHideouts.at(-1)
  const players = [...s.players()]
  const other = hideouts.filter((p) => p.id !== last)
  const open = other.filter(
    (p) => clear(s, p, 0.9) && !players.some((player) => player.hp && dist(player, p) < pickupRadius),
  )
  const available = open.length ? open : other
  const unused = available.filter((p) => !s.usedNukeHideouts.includes(p.id))
  // Start a new round only after exhausting the available spots. Still skip the last one.
  if (!unused.length) s.usedNukeHideouts = []
  const pool = unused.length ? unused : available
  const spot = pool[Math.floor(Math.random() * pool.length)]
  return { ...position(spot), target: 0, owner: 0, remaining: 0 }
}

export function updateNuke(s: Simulation) {
  const n = s.nuke
  if (!n) return
  if (!n.target) {
    let owner: Body | undefined
    for (const p of s.players())
      if (p.hp && dist(p, n) < pickupRadius) {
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
    // Record the original pickup before its coordinates start following the target.
    s.usedNukeHideouts.push(hideouts.findIndex((p) => p.x === n.x && p.z === n.z))
    n.owner = owner.id
    n.target = target.id
    s.launchAt = s.now + 3000
  }
  const target = s.bodies.get(n.target)
  if (!target?.hp || !s.inputs.has(n.owner)) {
    s.nuke = hideNuke(s)
    return
  }
  Object.assign(n, position(target))
  n.remaining = Math.round(s.launchAt - s.now)
  if (n.remaining > 0) return
  s.nuke = undefined
  s.nukeReady = s.now + NUKE_RESPAWN
  s.explode(n, NUKE_BLAST, n.owner, 2)
}
