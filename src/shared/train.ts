import type { Simulation } from './simulation.ts'
import { add, angle, facing, forward, overlap, position } from './math.ts'
import { ground, loop, nearby, railPose } from './map.ts'
import { hitbox, TRAIN_SPEED } from './state.ts'
import { impulse } from './physics.ts'

export function moveTrain(sim: Simulation, dt: number) {
  const engine = sim.train[0]
  if (sim.derailed && sim.now >= sim.derailed) sim.derailed = 0
  if (!sim.derailed) sim.distance = (sim.distance + dt * TRAIN_SPEED) % loop
  for (const b of sim.train) {
    const prev = position(b)
    if (!sim.derailed) {
      const r = railPose(sim.distance - b.style * 12.1, 9)
      Object.assign(b, r)
      b.y += 2
    } else {
      const t = (sim.derailed - sim.now) / 1000
      if (b === engine) {
        b.yaw += dt * (Math.sin(t * 2.1) * 1.95 + Math.cos(t * 4) * 1.1)
        if (b.x > 24 || b.x < -185 || Math.abs(b.z) > 114)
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
    if (dt) {
      b.vx = (b.x - prev.x) / dt
      b.vy = (b.y - prev.y) / dt
      b.vz = (b.z - prev.z) / dt
    }
    const box = hitbox(b)
    for (const obj of sim.bodies.values()) {
      if (
        obj.kind === 'train' ||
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
      if (obj.kind === 'player' && obj.y >= b.y + b.h / 2 + 0.32 && obj.vy <= 0) {
        obj.ride = b.id
        continue
      }
      const side = (obj.x - b.x) * Math.cos(b.yaw) + (obj.z - b.z) * Math.sin(b.yaw)
      const dir = b.yaw + ((side > 0 ? 1 : -1) * Math.PI) / 2
      impulse(obj, dir, 28, 11)
      Object.assign(obj, add(obj, forward(dir), 2))
      sim.hurt(obj, 9999, b.id, 'train')
    }
    for (const p of nearby(b.x, b.z, 7)) if (overlap(box, p)) sim.breakPart(p, 'train')
  }
}
