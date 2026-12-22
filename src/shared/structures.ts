import { buildingParts, buildings, ground, ladders, parts, type Part } from './map.ts'
import { RESET, type Body, type SceneState } from './state.ts'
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
  if (loose.length > 3) sim.fx('debris', loose[0], 2, undefined, 'collapse')
  for (const p of loose) {
    sim.removed.set(p.id, sim.now + RESET)
    sim.falling.set(p.id, 0)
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
        if (!b.hp || b.ride || b.holder || !(b.kind === 'player' || b.kind === 'npc' || b.kind === 'car'))
          continue
        if (Math.abs(b.x - p.x) > (b.w + p.w) / 2 || Math.abs(b.z - p.z) > (b.d + p.d) / 2) continue
        const top = b.y + b.h / 2
        if (bottom - drop >= top && bottom - next <= top) sim.hurt(b, Math.min(120, next * 22), 0)
      }
    if (bottom - next > base) sim.falling.set(id, next)
    else {
      sim.falling.delete(id)
      sim.landing.delete(id)
      if (id % 4 === 0 && sim.effects.length < 80) sim.fx('debris', { x: p.x, y: base + 0.2, z: p.z })
    }
  }
}

export function ladderNear(s: SceneState, p: Body) {
  if (p.ride || p.held || p.ladder || p.hp <= 0) return 0
  const index = ladders.findIndex((l) => {
    const feet = p.y - p.h / 2
    const roof = Math.abs(feet - l.top) < 1
    return (
      (roof || feet < 1) &&
      Math.abs(p.z - l.z) < 1.45 &&
      p.x > l.x - (roof ? 2.5 : 0.55) &&
      p.x < l.x + 1.65 &&
      !l.anchors.some((id) => s.removed.has(id))
    )
  })
  return index + 1
}
