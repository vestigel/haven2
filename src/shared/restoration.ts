import { stick } from './bombs.ts'
import {
  buildingParts,
  buildings,
  craterDepth,
  fillCraters,
  ladders,
  leveled,
  parts,
  RESTORE_MS,
  risingBox,
  roofHatches,
  surface,
  terrainBottom,
} from './map.ts'
import { clamp, mix, type Box, type Point } from './math.ts'
import { wheelHeight } from './physics.ts'
import type { Simulation } from './simulation.ts'
import { hitbox, isVehicle, RESET, type Body } from './state.ts'
import { inTunnel, tunnel } from './subway.ts'

// Start below any excavation in the footprint, including overlapping blasts.
function startingHeight(id: number, sim: Simulation, until: number) {
  const b = buildings[id]
  let depth = 0
  for (let i = sim.craters.length - 1; i >= 0; i--) {
    const c = sim.craters[i]
    // A fresh blast must never drive an emerging building back down.
    if (c.until - RESET > until - RESTORE_MS) continue
    const dx = Math.max(0, Math.abs(c.x - b.x) - b.w / 2)
    const dz = Math.max(0, Math.abs(c.z - b.z) - b.d / 2)
    depth += craterDepth(c, dx, dz, b.base - terrainBottom - depth)
  }
  return b.base - depth
}

// Passengers, held pieces and attached bombs follow their own hosts.
function independent(b: Body) {
  return !b.ride && !b.holder && b.kind !== 'rocket' && b.kind !== 'drone' && !(b.kind === 'bomb' && b.target)
}

// Move a stack from the bottom up before collision resolution. Otherwise a
// rising block penetrates the one above it and pushes it out sideways.
function lift(bodies: Body[], height: (b: Body) => number, structure = false) {
  const supports: { body: Body; oldTop: number }[] = []
  bodies.sort((a, b) => a.y - a.h / 2 - (b.y - b.h / 2))
  for (const b of bodies) {
    let floor = height(b)
    for (const { body, oldTop } of supports) {
      if (Math.abs(b.y - b.h / 2 - oldTop) > 0.02) continue
      const a = hitbox(body)
      const shape = hitbox(b)
      if (Math.abs(a.x - b.x) < (a.w + shape.w) / 2 && Math.abs(a.z - b.z) < (a.d + shape.d) / 2)
        floor = Math.max(floor, a.y + a.h / 2)
    }
    if (b.y >= floor + b.h / 2) continue
    if (b.kind === 'block' || isVehicle(b)) supports.push({ body: b, oldTop: b.y + b.h / 2 })
    // A ground mount would otherwise pull the bomb back through the building.
    if (structure && b.kind === 'bomb') stick(b)
    b.y = floor + b.h / 2
    b.vy = Math.max(0, b.vy)
    b.grounded = !b.vy
  }
}

function liftPickups(sim: Simulation, floor: (p: Point) => number) {
  for (const token of [sim.marshalDrop, sim.marshalNuke, sim.nuke])
    if (token && !token.target) token.y = Math.max(token.y, floor(token) + 1)
}

// Match the collision footprint, including vehicles parked across its edge.
function liftOnto(sim: Simulation, box: Box) {
  const top = box.y + box.h / 2
  const inside = (p: Point & { w?: number; d?: number }) =>
    Math.abs(p.x - box.x) < (box.w + (p.w ?? 0)) / 2 &&
    Math.abs(p.z - box.z) < (box.d + (p.d ?? 0)) / 2 &&
    !(p.y < tunnel.ceiling && inTunnel(p.x, p.z))
  liftPickups(sim, (p) => (inside(p) ? top : -Infinity))
  const bodies: Body[] = []
  for (const b of sim.bodies.values()) if (independent(b) && inside(hitbox(b))) bodies.push(b)
  lift(bodies, () => top, true)
}

function restoreCraters(sim: Simulation) {
  const old = sim.craters
  sim.craters = fillCraters(old, sim.now)
  if (old !== sim.craters) {
    // Include the last tick, when stationary bodies may already be asleep,
    // and wall-clock jumps that would exceed the solver's step height.
    const filling = old.filter((c) => c.until - sim.now <= RESTORE_MS)
    const bodies: Body[] = []
    for (const b of sim.bodies.values()) {
      if (!independent(b)) continue
      const reach = isVehicle(b) ? 1.6 : 0
      if (filling.some((c) => Math.hypot(b.x - c.x, b.z - c.z) < c.radius + reach)) bodies.push(b)
    }
    lift(bodies, (b) => (isVehicle(b) ? wheelHeight(b, sim).height : surface(b.x, b.z, sim.craters, b.y)))
    liftPickups(sim, (p) => surface(p.x, p.z, sim.craters, p.y))
  }
}

// Leave a lid over the stairwell only while something would fall through.
// Once clear, the normal route up and down the last flight is open again.
function occupiedHatch(sim: Simulation, id: number) {
  const hatch = roofHatches[id]
  for (const b of sim.bodies.values())
    if (
      independent(b) &&
      Math.abs(b.y - b.h / 2 - ladders[id].top) < 0.02 &&
      Math.abs(b.x - hatch.x) < hatch.w / 2 &&
      Math.abs(b.z - hatch.z) < hatch.d / 2
    )
      return true
  return false
}

export function restoreTerrain(sim: Simulation) {
  restoreCraters(sim)
  if (sim.covers.length)
    sim.covers = sim.covers.filter(
      (id) => occupiedHatch(sim, id) && !buildingParts[id].some((p) => sim.removed.has(p.id)),
    )
  if (!sim.removed.size && !sim.rising.size) return
  sim.rising.clear()
  const repairs = new Map<number, number>()
  let expired = false
  for (const [id, until] of sim.removed) {
    if (until - sim.now > RESTORE_MS) continue
    if (until <= sim.now) expired = true
    const part = parts[id]
    if (part.kind === 'roof') repairs.set(part.building, until)
  }
  for (const [id, until] of repairs) {
    const panels = buildingParts[id]
    // A missing panel or upper storey must not displace an occupied building.
    if (!leveled(id, sim.removed)) {
      repairs.delete(id)
      continue
    }
    // Fold any foundation or wall fragments into the same moving structure.
    for (const part of panels) if (!sim.removed.has(part.id)) sim.removed.set(part.id, until)
    const remaining = clamp((until - sim.now) / RESTORE_MS, 0, 1)
    const top = mix(ladders[id].top, startingHeight(id, sim, until), remaining)
    const box = risingBox(id, top)
    if (remaining > 0) sim.rising.set(id, box)
    liftOnto(sim, box)
    if (!remaining && occupiedHatch(sim, id)) sim.covers.push(id)
  }
  if (!expired) return
  for (const [id, time] of sim.removed)
    if (time <= sim.now) {
      const part = parts[id]
      // A standing building can also regain individual tiles over a crater.
      if (sim.craters.length && part.kind === 'floor' && !part.level && !repairs.has(part.building))
        liftOnto(sim, part)
      sim.removed.delete(id)
      sim.destroyed.delete(part.building)
      sim.stopFall(id)
    }
}
