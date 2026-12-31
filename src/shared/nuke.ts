import { buildings, buildingParts, ground, storey } from './map.ts'
import { dist, position, type Point } from './math.ts'
import type { Simulation } from './simulation.ts'
import { clear } from './spawn.ts'
import { BUILDING_RESET, NUKE_BLAST, NUKE_RESPAWN, type Body, type Nuke } from './state.ts'

// On the ground floor past the stairs. No map marker gives away the building.
const hideouts = buildings
  .filter((b) => b.d >= 16)
  .map((b, id) => {
    // Keep the pickup clear of both wall panels at a rounded corner.
    const inset = Math.max(2, b.radius)
    return { id, x: b.x + b.w / 2 - inset, y: b.base + 1, z: b.z - b.d / 2 + inset }
  })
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

// The Marshal's token has its own location and never resets the hidden timer.
// Only one countdown can run at once, so every player sees the same target.
export function updateNuke(s: Simulation) {
  if (s.marshalNuke?.target) return updateToken(s, true)
  updateToken(s, false)
  if (!s.nuke?.target) updateToken(s, true)
}

export function cancelStrike(s: Simulation, id: number) {
  if (s.nuke?.target === id || s.nuke?.owner === id) s.nuke = hideNuke(s)
  if (s.marshalNuke?.target === id || s.marshalNuke?.owner === id)
    s.marshalNuke = s.marshalDrop && { ...s.marshalDrop }
}

export function nearestOpponent(s: Simulation, owner: Body) {
  let target: Body | undefined
  for (const p of s.players()) {
    if (!p.hp || p === owner) continue
    if (!target || dist(owner, p) < dist(owner, target)) target = p
  }
  return target
}

function updateToken(s: Simulation, dropped: boolean) {
  const n = dropped ? s.marshalNuke : s.nuke
  if (!n) return
  if (!n.target) {
    let owner: Body | undefined
    for (const p of s.players())
      if (p.hp && dist(p, n) < pickupRadius) {
        owner = p
        break
      }
    if (!owner) return
    const target = nearestOpponent(s, owner)
    if (!target) return
    // Record the original pickup before its coordinates start following the target.
    if (!dropped) s.usedNukeHideouts.push(hideouts.findIndex((p) => p.x === n.x && p.z === n.z))
    n.owner = owner.id
    n.target = target.id
    s.launchAt = s.now + 3000
  }
  const target = s.bodies.get(n.target)
  if (!target?.hp || !s.inputs.has(n.owner)) {
    cancelStrike(s, n.target)
    return
  }
  Object.assign(n, position(target))
  n.remaining = Math.round(s.launchAt - s.now)
  if (n.remaining > 0) return
  if (dropped) s.marshalNuke = s.marshalDrop = undefined
  else {
    s.nuke = undefined
    s.nukeReady = s.now + NUKE_RESPAWN
  }
  s.explode(n, NUKE_BLAST, n.owner, 2)
}

// Test the full footprint, including corners clipped by the edge of the blast.
// Taking every panel at once avoids thousands of fall updates per strike.
export function levelBuildings(s: Simulation, at: Point, owner: number) {
  s.clouds.push({
    ...position(at),
    y: ground(at.x, at.z),
    radius: NUKE_BLAST,
    height: 19,
    building: -1,
    start: s.now,
  })
  for (const [id, b] of buildings.entries()) {
    const dx = Math.max(0, Math.abs(at.x - b.x) - b.w / 2)
    const dz = Math.max(0, Math.abs(at.z - b.z) - b.d / 2)
    if (Math.hypot(dx, dz) > NUKE_BLAST) continue
    s.rising.delete(id)
    const panels = buildingParts[id]
    if (panels.some((p) => !s.removed.has(p.id))) {
      s.fx('debris', { x: b.x, y: b.base, z: b.z }, 2, undefined, 'collapse')
      s.clouds.push({
        x: b.x,
        y: ground(b.x, b.z, s.craters),
        z: b.z,
        radius: Math.hypot(b.w, b.d) / 2 + 3,
        height: b.floors * storey + 3,
        building: id,
        start: s.now,
      })
    }
    for (const p of panels) {
      s.removed.set(p.id, s.now + BUILDING_RESET)
      s.stopFall(p.id)
    }
    s.recordDestruction(id, owner)
  }
}
