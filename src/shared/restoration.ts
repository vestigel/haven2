import { bridgeBottom, stationId, undermined } from './transit.ts'
import { EARTH_RISE_MS, Earth, earthLift } from './earth.ts'
import { stick } from './bombs.ts'
import {
  bridgeAt,
  buildingParts,
  buildings,
  ladders,
  leveled,
  parts,
  RESTORE_MS,
  risingBox,
  roofHatches,
  surface,
} from './map.ts'
import { clamp, mix, type Box, type Point } from './math.ts'
import { wheelHeight } from './physics.ts'
import type { Simulation } from './simulation.ts'
import { hitbox, isVehicle, type Body } from './state.ts'
import { inStation, inTunnel, onStairs, tunnel } from './subway.ts'

// Sample exposed ground once per repair. A later blast or an earth rise
// must not restart a building that is already carrying passengers.
function startingHeight(id: number, sim: Simulation, until: number) {
  const start = sim.riseStarts.get(id)
  if (start?.until === until) return start.height
  const b = buildings[id]
  const height = sim.earth.lowest(b.x, b.z, b.w, b.d, b.base)
  sim.riseStarts.set(id, { height, until })
  return height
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
  for (const drop of sim.drops) drop.y = Math.max(drop.y, floor(drop) + 1)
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

function riseEarth(sim: Simulation) {
  const old = sim.earth
  const closing = sim.now >= sim.earthRiseAt
  if (closing) {
    // Eruptions still in progress at this reset belong to the next cycle.
    old.volcanoes = old.volcanoes.filter((v) => v.resetAt > sim.now)
    // Keep the same phase after an empty room sleeps through multiple cycles.
    sim.earthRiseAt += (1 + Math.floor((sim.now - sim.earthRiseAt) / EARTH_RISE_MS)) * EARTH_RISE_MS
    old.lift = 0
    if (!old.columns.size) return
    for (const b of sim.bodies.values())
      if ((b.kind === 'player' || b.kind === 'npc' || b.kind === 'boss') && b.hp && old.covered(b))
        sim.hurt(b, b.hp, 0, 'earth')
    sim.earth = new Earth()
    sim.earth.transit = old.transit
    sim.earth.volcanoes = old.volcanoes
  } else {
    old.lift = earthLift(sim.now, sim.earthRiseAt)
    if (!old.lift || !old.columns.size) return
  }

  // Lift stacks before integration so sleeping objects, passengers and wheels
  // move with the same surface as walking players, including on a late join.
  const bodies: Body[] = []
  for (const b of sim.bodies.values()) {
    if (!independent(b)) continue
    const gap = old.passage(b.x, b.z, b.y)
    if (gap && !closing && gap.ceiling !== Infinity) continue
    if (gap || (isVehicle(b) && old.lowest(b.x, b.z, 3.2, 3.2, 0) < 0)) bodies.push(b)
  }
  lift(bodies, (b) => (isVehicle(b) ? wheelHeight(b, sim).height : surface(b.x, b.z, sim.earth, b.y)))
  liftPickups(sim, (p) => surface(p.x, p.z, sim.earth, p.y))
}

function restoreTransit(sim: Simulation) {
  const { transit } = sim.earth
  for (const [id, damage] of transit.broken) {
    if (damage.until > sim.now) continue
    // A repaired rail needs ballast. Wait for the shared refill if the
    // street under that section is still missing.
    if (id >= 0 && undermined(id, sim.earth)) {
      damage.until = sim.earthRiseAt
      continue
    }
    transit.broken.delete(id)
    transit.revision++
    if (id >= 0) continue
    // Only lift occupants of the new platform, stairs or deck itself.
    // Swimmers below the deck and traffic above the station stay put.
    function floor(p: Point, height: number) {
      if (id === stationId) {
        if (onStairs(p.x, p.z) || (p.y < tunnel.ceiling && inStation(p.x, p.z)))
          return surface(p.x, p.z, sim.earth, p.y)
      } else if (bridgeAt(p.x, p.z)?.id === id && p.y + height / 2 > bridgeBottom) return 0
      return -Infinity
    }
    const bodies = [...sim.bodies.values()].filter((b) => independent(b) && floor(b, b.h) > -Infinity)
    lift(bodies, (b) => floor(b, b.h), true)
    liftPickups(sim, (p) => floor(p, 0))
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
  riseEarth(sim)
  restoreTransit(sim)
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
  for (const id of sim.riseStarts.keys()) if (!sim.rising.has(id)) sim.riseStarts.delete(id)
  if (!expired) return
  for (const [id, time] of sim.removed)
    if (time <= sim.now) {
      const part = parts[id]
      // A standing building can also regain individual tiles over an excavation.
      if (sim.earth.columns.size && part.kind === 'floor' && !part.level && !repairs.has(part.building))
        liftOnto(sim, part)
      sim.removed.delete(id)
      sim.destroyed.delete(part.building)
      sim.stopFall(id)
    }
}
