import { body, type Body } from './state.ts'
import type { Simulation } from './simulation.ts'
import { add, forward, dist, position, facing } from './math.ts'
import { alertWitnesses, pursuit } from './pedestrians.ts'
import { trace, bulletDamage } from './weapons.ts'

export function marshal(id: number) {
  const boss = body(id, 'boss', -106, 4.6, 32, 4.4, 9.2, 3.5)
  boss.name = 'The Marshal'
  return boss
}

export function hunt(sim: Simulation, boss: Body, dt: number) {
  const nightmare = pursuit(sim, boss)
  let target = nightmare && sim.bodies.get(nightmare.target)
  let range = target ? dist(boss, target) : 75
  if (!nightmare)
    for (const p of sim.players()) {
      const d = dist(boss, p)
      if (p.hp && p.y > -3 && d < range) {
        target = p
        range = d
      }
    }
  boss.vx = boss.vz = 0
  if (!target) {
    boss.target = 0
    boss.pitch = 0
    return
  }
  if (boss.target !== target.id) {
    boss.target = target.id
    boss.until = sim.now + 900
  }
  boss.yaw = facing(boss, target)
  const pivot = add({ ...position(boss), y: boss.y + 0.45 }, forward(boss.yaw + Math.PI / 2), 1.8)
  const aim = facing(pivot, target)
  boss.pitch = Math.atan2(target.y - pivot.y, Math.hypot(target.x - pivot.x, target.z - pivot.z))
  if (range > 9) {
    const dir = forward(boss.yaw)
    boss.vx = dir.x * 3.8
    boss.vz = dir.z * 3.8
  }
  boss.cooldown -= dt
  const elapsed = sim.now - boss.until
  if (range > 48 || elapsed < 0 || elapsed % 2800 >= 1400 || boss.cooldown > 0) return
  boss.cooldown = 0.09
  const spread = () => (sim.rng() - 0.5) * 0.038
  const direction = forward(aim + spread(), boss.pitch + spread())
  const { point, object } = trace(sim, boss, pivot, direction, 50)
  alertWitnesses(sim, boss)
  sim.gunshot(add(pivot, direction, Math.min(4.5, dist(pivot, point))), point, true)
  if (object) {
    sim.hurt(object, bulletDamage(object, 4), boss.id)
    sim.fx('hit', point)
  }
}
