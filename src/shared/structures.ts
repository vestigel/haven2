import { buildingParts, buildings, ground, ladders, parts, type Part } from './map.ts'
import { BUILDING_RESET, isVehicle, type Input, type Body, type SceneState } from './state.ts'
import type { Simulation } from './simulation.ts'

function adjacent(a: Part, b: Part) {
  const x = (a.w + b.w) / 2 - Math.abs(a.x - b.x)
  const z = (a.d + b.d) / 2 - Math.abs(a.z - b.z)
  return x >= -0.001 && z >= -0.001 && (x > 0.01 || z > 0.01)
}

// Find unsupported connected spans from the foundation up. A connected deck
// bridges openings, but cannot float without a load path into the storey below.
export function unsupported(id: number, removed: Map<number, number>) {
  const active = buildingParts[id].filter((p) => !removed.has(p.id))
  const loose: Part[] = []
  let supports: Part[] = []
  const decks: Part[][] = []
  function supported(group: Part[], below: Part[], grounded: boolean) {
    if (grounded) return group
    const stable = group.filter((a) => below.some((b) => adjacent(a, b)))
    const pending = new Set(group)
    for (const p of stable) pending.delete(p)
    for (const p of stable) {
      for (const q of pending)
        if (adjacent(p, q)) {
          stable.push(q)
          pending.delete(q)
        }
    }
    loose.push(...pending)
    return stable
  }
  for (let level = 0; level <= buildings[id].floors; level++) {
    const row = active.filter((p) => p.level === level)
    const deck = supported(
      row.filter((p) => p.kind === 'floor' || p.kind === 'roof'),
      supports,
      level === 0,
    )
    decks.push(deck)
    const walls = supported(
      row.filter((p) => p.kind === 'wall'),
      [...deck, ...supports],
      level === 0,
    )
    for (const p of row) if (p.kind === 'entry' && !walls.some((q) => adjacent(p, q))) loose.push(p)
    // A lone corner cannot hold up the entire next storey. Allow a short
    // overhang, but require the central load to lie above the support span.
    const b = buildings[id]
    const balanced = [-1, 1].every(
      (sign) =>
        walls.some((p) => sign * (p.x - b.x) + p.w / 2 >= -1) &&
        walls.some((p) => sign * (p.z - b.z) + p.d / 2 >= -1),
    )
    supports = balanced ? walls : []
  }
  for (const stair of active)
    if (stair.kind === 'stairs') {
      // A flight needs a landing at each end, not just a floor beside it.
      const attached = [-1, 1].every((sign) => {
        const x = stair.x + (sign * stair.w) / 2
        return decks[stair.level + (sign > 0 ? 1 : 0)].some(
          (p) =>
            Math.abs(x - p.x) <= p.w / 2 + 0.001 && Math.abs(stair.z - p.z) < (stair.d + p.d) / 2 - 0.001,
        )
      })
      if (!attached) loose.push(stair)
    }
  return loose
}

// The simulation owns the falling panels. Clients reuse the original building
// meshes, so a collapse doesn't create hundreds of independently networked bodies.
export function collapse(sim: Simulation, id: number) {
  const loose = unsupported(id, sim.removed)
  if (loose.length > 3) {
    sim.fx('debris', loose[0], 2, undefined, 'collapse')
    sim.collapseDust(id)
  }
  for (const p of loose) {
    sim.removed.set(p.id, sim.now + BUILDING_RESET)
    sim.falling.set(p.id, 0)
    sim.fallOwners.set(p.id, sim.damageOwners.get(id) ?? 0)
  }
  for (const p of loose) {
    let base = ground(p.x, p.z, sim.craters)
    for (const q of buildingParts[id])
      if (q.kind === 'floor' && !sim.removed.has(q.id) && q.level <= p.level && adjacent(p, q))
        base = Math.max(base, q.y + q.h / 2)
    sim.landing.set(p.id, base)
  }
  // Repair together so a timer cannot bring back a roof before its supports.
  let until = 0
  for (const p of buildingParts[id]) until = Math.max(until, sim.removed.get(p.id) ?? 0)
  for (const p of buildingParts[id]) if (sim.removed.has(p.id)) sim.removed.set(p.id, until)
}

export function dropPanels(sim: Simulation, dt: number) {
  for (const [id, drop] of sim.falling) {
    const p = parts[id]
    // d = g t² / 2, using the same acceleration as players and vehicles.
    const next = (Math.sqrt(drop) + Math.sqrt(19 / 2) * dt) ** 2
    const bottom = p.y - p.h / 2
    const base = sim.landing.get(id) ?? 0
    if (next > 0.4)
      for (const b of sim.bodies.values()) {
        if (!b.hp || b.ride || b.holder || !(b.kind === 'player' || b.kind === 'npc' || isVehicle(b)))
          continue
        if (Math.abs(b.x - p.x) > (b.w + p.w) / 2 || Math.abs(b.z - p.z) > (b.d + p.d) / 2) continue
        const top = b.y + b.h / 2
        if (bottom - drop >= top && bottom - next <= top)
          sim.hurt(b, Math.min(120, next * 22), sim.fallOwners.get(id) ?? 0)
      }
    if (bottom - next > base) sim.falling.set(id, next)
    else {
      sim.falling.delete(id)
      sim.landing.delete(id)
      sim.fallOwners.delete(id)
      if (id % 4 === 0 && sim.effects.length < 80) sim.fx('debris', { x: p.x, y: base + 0.2, z: p.z })
    }
  }
}

// A rising building owns its ladder before the static wall panels return.
export function ladderTop(s: SceneState, id: number) {
  const l = ladders[id]
  const box = s.rising?.get(id)
  if (!box) return l.anchors.some((anchor) => s.removed.has(anchor)) ? undefined : l.top
  const top = box.y + box.h / 2
  if (top > ground(l.x, l.z, s.craters) + 0.55) return top
}

export function ladderNear(s: SceneState, p: Body) {
  if (p.ride || p.held || p.ladder || p.hp <= 0) return 0
  const index = ladders.findIndex((l, id) => {
    if (Math.abs(p.z - l.z) >= 0.85 || p.x >= l.x + 0.8 || p.x <= l.x - 1.65) return false
    const top = ladderTop(s, id)
    if (top === undefined) return false
    const feet = p.y - p.h / 2
    return (
      Math.abs(feet - top) < 0.5 || (p.x > l.x - 0.55 && Math.abs(feet - ground(l.x, l.z, s.craters)) < 0.55)
    )
  })
  return index + 1
}

// Automatic climbing remembers the approach axis, including strafing.
// Players who interact directly can use the usual forward/back controls.
export const CLIMB_SPEED = 9.6
const climbAxes = new WeakMap<Body, { move: number; strafe: number; top: number }>()
export function climb(s: SceneState, p: Body, i: Input, dt: number) {
  if (!p.ladder) {
    if (i.jump || p.vy > 0 || (!i.use && !i.move && !i.strafe)) return false
    const id = ladderNear(s, p)
    if (!id) return false
    const l = ladders[id - 1]
    const top = ladderTop(s, id - 1)!
    if (i.use) {
      climbAxes.set(p, { move: 1, strafe: 0, top })
      i.use = false
    } else {
      const direction = Math.abs(p.y - p.h / 2 - top) < 0.5 ? -1 : 1
      const dx = i.move * Math.sin(i.yaw) + i.strafe * Math.cos(i.yaw)
      const dz = i.strafe * Math.sin(i.yaw) - i.move * Math.cos(i.yaw)
      const fromSide =
        direction > 0 &&
        Math.abs(p.x - l.x) < 0.4 &&
        Math.abs(dx) < 0.1 &&
        Math.abs(dz) > 0.1 &&
        dz * (l.z - p.z) >= 0
      if (dx * direction >= -0.1 && !fromSide) return false
      const scale = direction / Math.hypot(i.move, i.strafe)
      climbAxes.set(p, { move: i.move * scale, strafe: i.strafe * scale, top })
    }
    p.ladder = id
  }
  const l = ladders[p.ladder - 1]
  const top = ladderTop(s, p.ladder - 1)
  if (i.use || i.jump || top === undefined) {
    p.ladder = 0
    p.vx = 4
    p.vy = i.jump ? 6 : 0
    i.jump = i.use = false
    return false
  }
  const axis = climbAxes.get(p) ?? { move: 1, strafe: 0, top }
  const speed = Math.max(-1, Math.min(1, i.move * axis.move + i.strafe * axis.strafe))
  p.x = l.x
  p.z = l.z
  p.vx = p.vz = 0
  p.vy = speed * CLIMB_SPEED
  p.y += top - axis.top + p.vy * dt
  axis.top = top
  p.grounded = false
  const feet = p.y - p.h / 2
  if ((feet >= top && speed > 0) || (feet <= ground(l.x, l.z, s.craters) && speed < 0)) {
    p.x += speed > 0 ? -1.45 : 0.7
    p.y = (speed > 0 ? top : ground(p.x, p.z, s.craters)) + p.h / 2
    p.ladder = 0
    p.vy = 0
    p.grounded = true
  }
  return true
}
