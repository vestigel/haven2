import type { Simulation } from './simulation.ts'
import { clamp, add, angle, facing, forward, overlap, position } from './math.ts'
import { parts, ground, inTunnel, loop, nearby, railPose, railSamples, stationDistance } from './map.ts'
import { hitbox, restrained, DERAIL_MS, TRAIN_AXLE, TRAIN_SPEED, type Body } from './state.ts'
import { integrate, impulse } from './physics.ts'
import { clearingTrack } from './grind.ts'

export const carSpacing = 12.1
// Sweep from the last axle through the engine's leading wheels. Keep the
// distance continuous here so a step across the loop seam can't skip a gap.
function gap(sim: Simulation, distance: number, advance = 0) {
  return sim.earth.transit.gap(
    distance - (sim.train.length - 1) * carSpacing - TRAIN_AXLE,
    distance + TRAIN_AXLE + advance,
  )
}
// Compare wheel height too, or a train on the street could snap into the subway.
function trackContact(sim: Simulation) {
  for (const car of sim.train) {
    if (sim.thrownTrain && car.vy > 1) continue
    const offset = car.style * carSpacing
    if (!sim.thrownTrain && offset) {
      const original = railPose(sim.distance - offset)
      if (Math.hypot(car.x - original.x, car.z - original.z) < 3) continue
    }
    let best = 2.25 ** 2,
      match: number | undefined
    for (let d = 0; d < railSamples.length; d++) {
      const r = railSamples[d]
      if (Math.abs(car.x - r.x) > 2.25 || Math.abs(car.y - car.h / 2 - r.y) > 1.25) continue
      const distance = (car.x - r.x) ** 2 + (car.z - r.z) ** 2
      if (distance < best && !gap(sim, d + offset, TRAIN_SPEED)) {
        best = distance
        match = d
      }
    }
    if (match !== undefined) return (match + offset) % loop
  }
}

const boarding = new WeakMap<Body, { start: number; rise: number; dx: number; dz: number }>()
export function bounceOntoRoof(p: Body, car: Body, now: number) {
  const jump = boarding.get(p)
  if (!jump) return
  const t = clamp((now - jump.start) / 850, 0, 1)
  const slide = Math.max(0, 1 - 2 * t) ** 2
  p.x += jump.dx * slide
  p.z += jump.dz * slide
  p.y += 7 * t * (1 - t) - jump.rise * slide
  p.vy += (7 * (1 - 2 * t) + 4 * jump.rise * Math.max(0, 1 - 2 * t)) / 0.85
  if (t === 1) {
    boarding.delete(p)
    p.vy = car.vy
  }
}

export function derail(sim: Simulation, carriage: Body, owner: number) {
  if (sim.derailed || carriage.holder) return
  sim.record(owner, 'trains')
  sim.stationUntil = 0
  sim.derailed = sim.now + DERAIL_MS
  if (!sim.thrownTrain) sim.train[0].yaw += 0.56
  sim.fx('derail', carriage)
}

function enclosed(sim: Simulation) {
  return sim.train.some((car) => inTunnel(car.x, car.z) && car.y < 0)
}

export function moveTrain(sim: Simulation, dt: number) {
  const engine = sim.train[0]
  if (engine.holder) return
  const rejoining = sim.derailed && sim.now >= sim.derailed
  if (rejoining) {
    let contact = trackContact(sim) ?? sim.distance
    // If the old route is still severed, find a continuous stretch long
    // enough for all five cars, or wait for repairs if none remains.
    let searched = 0
    while (gap(sim, contact, TRAIN_SPEED)) {
      if (++searched > railSamples.length) {
        sim.derailed = sim.now + 1000
        return
      }
      contact = (contact + 1) % loop
    }
    sim.distance = contact
    sim.stationUntil = 0
    sim.derailed = 0
    sim.thrownTrain = false
  }
  if (!sim.derailed) {
    const remaining = sim.earth.transit.stationOpen
      ? (stationDistance - sim.distance + loop) % loop
      : Infinity
    // Brake on approach, dwell for boarding, then accelerate out of the station.
    const approach = remaining > 0 ? Math.sqrt(4 * remaining) : TRAIN_SPEED
    const departure = sim.stationUntil ? Math.max(0, (2 * (sim.now - sim.stationUntil)) / 1000) : TRAIN_SPEED
    const speed = Math.min(TRAIN_SPEED, approach, departure)
    const travel = dt * speed
    const stop = remaining > 0 && travel >= remaining
    const damage = gap(sim, sim.distance, stop ? remaining : travel)
    if (damage) {
      sim.thrownTrain = !enclosed(sim)
      derail(sim, engine, damage.owner)
      // The first tick after spawning or rejoining may have no velocity yet.
      for (const car of sim.train) {
        const dir = forward(car.yaw)
        car.vx = dir.x * speed
        car.vz = dir.z * speed
      }
    } else if (stop) {
      sim.distance = stationDistance
      sim.stationUntil = sim.now + 10000
    } else sim.distance = (sim.distance + travel) % loop
  }
  const riders = [...sim.players()].filter((p) => p.hp && sim.bodies.get(p.ride)?.kind === 'train')
  const owner = sim.derailed ? undefined : (riders.find((p) => p.id === engine.owner) ?? riders[0])
  for (const car of sim.train) car.owner = owner?.id ?? 0
  // A derailment in the enclosed section can rock the cars, but the lining
  // keeps them below the streets until service resumes.
  const underground = sim.derailed && !sim.thrownTrain && enclosed(sim)
  // If an already derailed carriage reaches a cut, let each car coast
  // independently. Scripted links would drag a caught car up the far wall.
  if (sim.derailed && !underground && !sim.thrownTrain && sim.earth.columns.size) {
    for (const car of sim.train) {
      const { w, d } = hitbox(car)
      if (sim.earth.lowest(car.x, car.z, w, d, 0) < 0) {
        sim.thrownTrain = true
        // The scripted launch can change height by 18 m in one tick.
        for (const b of sim.train) b.vy = Math.min(0, b.vy)
        break
      }
    }
  }
  for (const b of sim.train) {
    const prev = position(b)
    if (sim.thrownTrain) {
      integrate(b, sim, dt, (id) => id >= 0 && sim.breakPart(parts[id], 'train', b.owner))
    } else if (!sim.derailed || underground) {
      const r = railPose(sim.distance - b.style * carSpacing, 9)
      Object.assign(b, r)
      b.y += 2
      if (underground) {
        const elapsed = DERAIL_MS / 1000 - (sim.derailed - sim.now) / 1000
        b.roll += 0.32 * Math.sin(6 * elapsed + b.style) * Math.exp(-elapsed * 0.32)
        b.z += 0.4 * Math.sin(elapsed * 1.5) * Math.exp(-elapsed * 0.25)
      }
    } else {
      const t = (sim.derailed - sim.now) / 1000
      if (b === engine) {
        b.yaw += dt * (Math.sin(t * 2.1) * 1.95 + Math.cos(t * 4) * 1.1)
        if (b.x > 24 || b.x < -320 || Math.abs(b.z) > 114)
          b.yaw = angle(b.yaw, facing(b, { x: -80, y: 0, z: 12 }), 0.1)
        Object.assign(b, add(b, forward(b.yaw), dt * 24))
      } else {
        const link = sim.train[b.style - 1]
        b.yaw = facing(b, link)
        Object.assign(b, add(position(link), forward(b.yaw), -11.6))
      }
      b.roll = 0.32 * Math.sin(t * 6 + b.style)
      b.y = ground(b.x, b.z, sim.earth) + 2 + Math.max(0, t - 21) * 2
    }
    if (rejoining) b.vx = b.vy = b.vz = 0
    else if (dt && !sim.thrownTrain) {
      b.vx = (b.x - prev.x) / dt
      b.vy = (b.y - prev.y) / dt
      b.vz = (b.z - prev.z) / dt
    }
    const box = hitbox(b)
    for (const obj of sim.bodies.values()) {
      if (
        obj.kind === 'train' ||
        obj.kind === 'bomb' ||
        obj.kind === 'ball' ||
        obj.ride ||
        obj.holder ||
        Math.abs(obj.x - b.x) > 11 ||
        !overlap(box, hitbox(obj))
      )
        continue
      if (obj.kind === 'pad') derail(sim, b, obj.owner)
      if (obj.kind === 'player') {
        if (!obj.hp || obj.grind || restrained(sim, obj) || clearingTrack(obj, sim.now)) continue
        const roof = b.y + b.h / 2
        if (obj.y > roof + 0.32 && obj.vy > 0) continue
        obj.ladder = 0
        obj.ride = b.id
        if (obj.y < roof + 0.32) {
          boarding.set(obj, {
            start: sim.now,
            rise: roof + obj.h / 2 - obj.y,
            dx: obj.x - b.x,
            dz: obj.z - b.z,
          })
          sim.fx('bounce', obj)
        }
        continue
      }
      const side = (obj.x - b.x) * Math.cos(b.yaw) + (obj.z - b.z) * Math.sin(b.yaw)
      const dir = b.yaw + ((side > 0 ? 1 : -1) * Math.PI) / 2
      impulse(obj, dir, 28, 11)
      Object.assign(obj, add(obj, forward(dir), 2))
      sim.hurt(obj, 9999, b.id, 'train')
    }
    for (const p of nearby(b.x, b.z, 7)) if (overlap(box, p)) sim.breakPart(p, 'train', b.owner)
  }
}
