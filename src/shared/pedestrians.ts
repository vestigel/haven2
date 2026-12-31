import { ground, sidewalks, touchesRoad } from './map.ts'
import { clear, clearSite } from './spawn.ts'
import { body, MOVE_SCALE, type Body, type Power, type SceneState } from './state.ts'
import { dist, facing, forward } from './math.ts'
import type { Simulation } from './simulation.ts'
import { trace } from './weapons.ts'

// Keep spare walks so a returning pedestrian can always try another block.
// Save files and clients refer to the same deterministic list by index.
export const pedestrianCount = 267
const reach = 4
const clearance = 0.8
export const routes: typeof sidewalks = []
function walkable({ x, z, dx, dz }: (typeof sidewalks)[number]) {
  for (let t = -reach; t <= reach; t++) {
    const px = x + t * dx,
      pz = z + t * dz
    const y = ground(px, pz)
    if (y < 0 || touchesRoad(px, pz, 0, 0, 8.6) || !clearSite({ x: px, y: y + 0.87, z: pz }, clearance))
      return false
  }
  return true
}
for (const p of sidewalks) {
  // Leave at least four metres between even the nearest ends of two walks.
  if (routes.some((r) => Math.hypot(r.x - p.x, r.z - p.z) < 2 * reach + 4)) continue
  if (walkable(p)) routes.push({ ...p, dx: p.dx * reach, dz: p.dz * reach })
}

export function pedestrianSpawn(s: SceneState, id: number, previous?: Body) {
  const walkers = [...s.bodies.values()].filter((b) => b.kind === 'npc' && b.hp)
  const taken = new Set(walkers.map((b) => b.source))
  const free = routes.map((_, i) => i).filter((i) => !taken.has(i) && i !== previous?.source)
  while (free.length) {
    const [index] = free.splice(Math.floor(Math.random() * free.length), 1)
    const { x, z, dx, dz } = routes[index]
    const offset = Math.random() * 1.6 - 0.8
    const px = x + dx * offset,
      pz = z + dz * offset
    if (previous && Math.hypot(previous.x - px, previous.z - pz) < 35) continue
    if (s.craters.some((c) => Math.hypot(c.x - x, c.z - z) < c.radius + reach + clearance)) continue
    // A pursuit can take a walker far from their reserved sidewalk.
    if (walkers.some((b) => Math.hypot(b.x - px, b.z - pz) < 5)) continue
    const n = body(id, 'npc', px, ground(px, pz) + 0.87, pz, 0.68, 1.74, 0.68, previous?.style ?? index % 7)
    if (!clear(s, n, clearance)) continue
    n.source = index
    n.target = offset < 0 ? 1 : -1
    n.cooldown = 1
    return n
  }
}
function sees(sim: Simulation, n: Body, target: Body) {
  const d = dist(n, target)
  if (!d) return true
  const direction = { x: target.x - n.x, y: target.y - n.y, z: target.z - n.z }
  const front = forward(n.yaw)
  if (front.x * direction.x + front.z * direction.z < 0) return false
  const ray = { x: direction.x / d, y: direction.y / d, z: direction.z / d }
  return trace(sim, n, n, ray, d + 0.1).object === target
}

// A subset of pedestrians will confront a nearby shooter or a visible attacker.
// Route direction stays in target so they can resume the walk after the pursuit.
export function alertWitnesses(sim: Simulation, attacker: Body, victim?: Body) {
  for (const n of sim.bodies.values()) {
    if (n.kind !== 'npc' || !n.hp || n.holder || n.stun || n.id % 3 !== 0 || n === victim) continue
    // Forced pursuits use the power's deadline instead of a witness timer.
    if (n.summonedFor || (n.aggressor && !n.until)) continue
    if (Math.abs(n.x - attacker.x) > 26 || dist(n, attacker) > (victim ? 26 : 13)) continue
    if (victim && (dist(n, victim) > 20 || !sees(sim, n, victim))) continue
    if (n.aggressor !== attacker.id) n.cooldown = 0.42
    n.aggressor = attacker.id
    n.until = sim.now + 9000
  }
}

// If two players are in darkness at once, hunt the nearer one. A summoned
// crowd stays with its own victim even when another player fires nearby.
export function pursuit(sim: Simulation, n: Body) {
  let best: Power | undefined
  let range = Infinity
  for (const power of sim.powers) {
    if (n.summonedFor ? power.kind !== 'mob' || power.target !== n.summonedFor : power.kind !== 'night')
      continue
    const target = sim.bodies.get(power.target)
    if (!target?.hp) continue
    const d = dist(n, target)
    if (d < range) {
      range = d
      best = power
    }
  }
  return best
}

function fight(sim: Simulation, n: Body, power?: Power) {
  if (power) {
    n.aggressor = power.target
    n.until = 0
  }
  const target = sim.bodies.get(n.aggressor)
  if (!target?.hp || (!power && (sim.now >= n.until || dist(n, target) > 32))) {
    n.aggressor = n.swing = 0
    return false
  }
  const victim = (power && sim.bodies.get(target.ride)) ?? target
  n.yaw = facing(n, victim)
  const reach =
    victim !== target ? Math.max(victim.w, victim.d) / 2 + 0.9 : target.kind === 'boss' ? 3.7 : 1.7
  const distance = Math.hypot(n.x - victim.x, n.z - victim.z)
  const speed = distance > reach - 0.35 ? (power ? 8.8 : 5.8) : 0
  // Spread around both flanks on approach, then face inward for the swing.
  if (power && distance > reach && distance < 7) n.yaw += ((n.id % 7) - 3) * 0.19
  n.vx = Math.sin(n.yaw) * speed
  n.vz = -Math.cos(n.yaw) * speed
  if (distance <= reach && n.cooldown <= 0 && Math.abs(n.y - (victim.y - victim.h / 2 + 1)) < 1.4) {
    // Wait briefly before tracing through a crowded front row again.
    if (!sees(sim, n, victim)) {
      n.cooldown = 0.15
      return true
    }
    n.cooldown = 1.05
    n.swing = 0.38
    sim.fx('hit', victim, 1, undefined, 'flesh_hit')
    sim.hurt(victim, power ? 6 : 16, power?.owner ?? n.id)
  }
  return true
}

export function walk(n: Body, dt: number, sim?: Simulation) {
  n.swing = Math.max(0, n.swing - dt)
  n.stun = Math.max(0, n.stun - dt)
  if (n.stun || !n.hp) return
  n.cooldown -= dt
  if (sim) {
    const power = sim.powers.length ? pursuit(sim, n) : undefined
    if ((power || n.aggressor) && fight(sim, n, power)) return
  }
  if (n.summonedFor) {
    n.vx = n.vz = 0
    return
  }
  const r = routes[n.source]
  if (r) {
    const target = () => ({ x: r.x + n.target * r.dx, z: r.z + n.target * r.dz, y: n.y })
    const destination = target()
    if (
      Math.hypot(n.x - destination.x, n.z - destination.z) < 0.45 ||
      (n.cooldown <= 0 && Math.hypot(n.vx, n.vz) < 0.1)
    ) {
      n.target *= -1
      n.cooldown = 1.2
    }
    n.yaw = facing(n, target())
  }
  const speed = (1.1 + n.style * 0.09) * MOVE_SCALE
  n.vx = Math.sin(n.yaw) * speed
  n.vz = -Math.cos(n.yaw) * speed
}
