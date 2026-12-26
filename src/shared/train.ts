import type { Simulation } from './simulation.ts'
import { clamp, add, angle, facing, forward, overlap, position } from './math.ts'
import { city, parts, ground, inTunnel, loop, nearby, railPose, stationDistance } from './map.ts'
import { hitbox, TRAIN_SPEED, type Body } from './state.ts'
import { integrate, impulse } from './physics.ts'

// A one-metre sample spacing is smaller than the capture width of the rails.
// Compare wheel height too, or a train on the street could snap into the subway.
const rail = Array.from({ length: Math.ceil(loop) }, (_, d) => railPose(d))
const spacing = 12.1
function trackContact(sim: Simulation) {
  // Give a trampoline time to lift the cars clear of their original track.
  if (sim.derailed - sim.now > 22500 && !sim.thrownTrain) return
  for (const car of sim.train) {
    if (sim.thrownTrain && car.vy > 1) continue
    const offset = car.style * spacing
    if (!sim.thrownTrain && offset) {
      const original = railPose(sim.distance - offset)
      if (Math.hypot(car.x - original.x, car.z - original.z) < 3) continue
    }
    let best = 2.25 ** 2,
      match: number | undefined
    for (let d = 0; d < rail.length; d++) {
      const r = rail[d]
      if (Math.abs(car.x - r.x) > 2.25 || Math.abs(car.y - car.h / 2 - r.y) > 1.25) continue
      const distance = (car.x - r.x) ** 2 + (car.z - r.z) ** 2
      if (distance < best) {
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

export function moveTrain(sim: Simulation, dt: number) {
  const engine = sim.train[0]
  if (engine.holder) return
  const contact = sim.derailed ? trackContact(sim) : undefined
  const rejoining = sim.derailed && (contact !== undefined || sim.now >= sim.derailed)
  if (contact !== undefined) {
    sim.distance = contact
    sim.stationUntil = 0
  }
  if (rejoining) {
    sim.derailed = 0
    sim.thrownTrain = false
  }
  const riders = [...sim.players()].filter((p) => p.hp && sim.bodies.get(p.ride)?.kind === 'train')
  const driver = sim.derailed ? undefined : (riders.find((p) => p.id === engine.owner) ?? riders[0])
  for (const car of sim.train) car.owner = driver?.id ?? 0
  if (!driver) sim.manualSpeed = undefined
  else {
    const throttle = sim.inputs.get(driver.id)!.move
    if (throttle) {
      const current = sim.manualSpeed ?? Math.hypot(engine.vx, engine.vz)
      sim.manualSpeed = clamp(current + throttle * dt * 7, 0, 32)
      sim.stationUntil = 0
    }
  }
  if (sim.manualSpeed !== undefined) {
    sim.distance = (sim.distance + dt * sim.manualSpeed) % loop
  } else if (!sim.derailed && sim.now >= sim.stationUntil) {
    const remaining = (stationDistance - sim.distance + loop) % loop
    // Brake on approach, dwell for boarding, then accelerate out of the station.
    const approach = remaining > 0 ? Math.sqrt(4 * remaining) : TRAIN_SPEED
    const departure = sim.stationUntil ? (2 * (sim.now - sim.stationUntil)) / 1000 : TRAIN_SPEED
    const advance = dt * Math.min(TRAIN_SPEED, approach, departure)
    if (remaining > 0 && advance >= remaining) {
      sim.distance = stationDistance
      sim.stationUntil = sim.now + 10000
    } else sim.distance = (sim.distance + advance) % loop
  }
  // A derailment in the enclosed section can rock the cars, but the lining
  // keeps them below the streets until service resumes.
  const enclosed = sim.derailed && sim.train.some((car) => inTunnel(car.x, car.z) && car.y < 0)
  for (const b of sim.train) {
    const prev = position(b)
    if (sim.thrownTrain) {
      integrate(b, sim, dt, (id) => id >= 0 && sim.breakPart(parts[id], 'train', b.owner))
    } else if (!sim.derailed || enclosed) {
      const r = railPose(sim.distance - b.style * spacing, 9)
      Object.assign(b, r)
      b.y += 2
      if (enclosed) {
        const elapsed = 23 - (sim.derailed - sim.now) / 1000
        b.roll += 0.32 * Math.sin(6 * elapsed + b.style) * Math.exp(-elapsed * 0.32)
        b.z += 0.4 * Math.sin(elapsed * 1.5) * Math.exp(-elapsed * 0.25)
      }
    } else {
      const t = (sim.derailed - sim.now) / 1000
      if (b === engine) {
        b.yaw += dt * (Math.sin(t * 2.1) * 1.95 + Math.cos(t * 4) * 1.1)
        if (b.x > 24 || b.x < city.west - 2 || Math.abs(b.z) > 114)
          b.yaw = angle(b.yaw, facing(b, { x: -80, y: 0, z: 12 }), 0.1)
        Object.assign(b, add(b, forward(b.yaw), dt * 24))
      } else {
        const link = sim.train[b.style - 1]
        b.yaw = facing(b, link)
        Object.assign(b, add(position(link), forward(b.yaw), -11.6))
      }
      b.roll = 0.32 * Math.sin(t * 6 + b.style)
      b.y = ground(b.x, b.z) + 2 + Math.max(0, t - 21) * 2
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
        obj.ride ||
        obj.holder ||
        Math.abs(obj.x - b.x) > 11 ||
        !overlap(box, hitbox(obj))
      )
        continue
      if (obj.kind === 'pad' && !sim.derailed) {
        sim.derailed = sim.now + 23000
        engine.yaw += 0.56
        sim.fx('derail', b)
      }
      if (obj.kind === 'player') {
        if (!obj.hp) continue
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
      // A flung car can still overlap on the next tick. Only count closing speed.
      if (obj.kind === 'car') {
        const dx = obj.x - b.x,
          dy = obj.y - b.y,
          dz = obj.z - b.z
        const closing =
          ((b.vx - obj.vx) * dx + (b.vy - obj.vy) * dy + (b.vz - obj.vz) * dz) / (Math.hypot(dx, dy, dz) || 1)
        if (closing <= 0) continue
        sim.hurt(obj, closing * 6, b.id, 'impact')
      }
      impulse(obj, dir, 28, 11)
      Object.assign(obj, add(obj, forward(dir), 2))
      if (obj.kind !== 'car') sim.hurt(obj, 9999, b.id, 'train')
    }
    for (const p of nearby(b.x, b.z, 7)) if (overlap(box, p)) sim.breakPart(p, 'train', b.owner)
  }
}
