import {
  ground,
  originalStreets,
  westStreets,
  originalAvenues,
  northAvenues,
  legacyStreets,
  city,
} from './map.ts'
import { body, MOVE_SCALE, type Body } from './state.ts'
import { dist, facing, forward } from './math.ts'
import type { Simulation } from './simulation.ts'
import { trace } from './weapons.ts'

// Short pedestrian routes keep each district populated even in a long-lived room.
type Route = { x: number; z: number; dx: number; dz: number }
export const routes: Route[] = []
for (const x of originalStreets) {
  for (const z of [-73, -12, 12, 56, 78]) {
    for (const side of [-1, 1]) routes.push({ x: x + side * 9.35, z, dx: 0, dz: z === 56 ? 12 : 7 })
  }
}
for (const z of originalAvenues)
  for (const x of [-132, -80, -26]) {
    routes.push({ x, z: z + (z === 87 ? -9.5 : 9.5), dx: 10, dz: 0 })
  }
for (const z of [-164, -104, -64, -13, 16, 55, 98, 151]) {
  routes.push({ x: 38, z, dx: 0, dz: 12 })
}
for (const x of [-244, -180, -114, -66, -9]) {
  routes.push({ x, z: 167, dx: 0, dz: 18 }, { x, z: city.north - 50, dx: 0, dz: 20 })
}
for (const z of [-95, -5, 45, 100]) routes.push({ x: -259, z, dx: 10, dz: 0 })
for (const x of westStreets) {
  for (const z of [-64, -9, 14, 55, 72]) {
    for (const side of [-1, 1]) routes.push({ x: x + side * 9.35, z, dx: 0, dz: 7 })
  }
  for (const z of originalAvenues) routes.push({ x: x + 26.5, z: z + (z === 87 ? -9.5 : 9.5), dx: 10, dz: 0 })
}
for (const z of [-104, 0, 104]) routes.push({ x: city.west - 37, z, dx: 12, dz: 0 })
// Keep route indices from live v3 saves stable before adding the north sidewalks.
for (const x of [...originalStreets, ...westStreets])
  for (const z of [-338, -280, 23, 41, 65])
    for (const side of [-1, 1]) routes.push({ x: x + side * 7.85, z, dx: 0, dz: 5 })
for (const z of [-88, -61, -27, -9, 8, 25, 47, 70, 90])
  routes.push({ x: 16.5, z, dx: 0, dz: 7 }, { x: 34, z, dx: 0, dz: 7 })
for (const z of northAvenues)
  for (const x of legacyStreets) {
    for (const side of [-1, 1]) routes.push({ x: x + side * 9.5, z: z + 31, dx: 0, dz: 9 })
    if (x < 0) routes.push({ x: x + 26.5, z: z + 9.5, dx: 10, dz: 0 })
  }
export function pedestrian(id: number, index: number, offset = (((index * 17) % 21) - 10) / 13) {
  const { x, z, dx, dz } = routes[index]
  const px = x + dx * offset,
    pz = z + dz * offset
  const n = body(id, 'npc', px, ground(px, pz) + 0.87, pz, 0.68, 1.74, 0.68, index % 7)
  n.source = index
  n.target = offset < 0 ? 1 : -1
  n.cooldown = 1
  return n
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
    if (Math.abs(n.x - attacker.x) > 26 || dist(n, attacker) > (victim ? 26 : 13)) continue
    if (victim && (dist(n, victim) > 20 || !sees(sim, n, victim))) continue
    if (n.aggressor !== attacker.id) n.cooldown = 0.42
    n.aggressor = attacker.id
    n.until = sim.now + 9000
  }
}

function fight(sim: Simulation, n: Body) {
  const target = sim.bodies.get(n.aggressor)
  if (!target?.hp || sim.now >= n.until || dist(n, target) > 32) {
    n.aggressor = n.swing = 0
    return false
  }
  n.yaw = facing(n, target)
  const reach = 1.7 + (target.kind === 'boss' ? 2 : 0)
  const distance = Math.hypot(n.x - target.x, n.z - target.z)
  const speed = distance > reach - 0.35 ? 5.8 : 0
  n.vx = Math.sin(n.yaw) * speed
  n.vz = -Math.cos(n.yaw) * speed
  if (
    distance <= reach &&
    n.cooldown <= 0 &&
    Math.abs(n.y - (target.y - target.h / 2 + 1)) < 1.4 &&
    sees(sim, n, target)
  ) {
    n.cooldown = 1.05
    n.swing = 0.38
    sim.fx('hit', target, 1, undefined, 'flesh_hit')
    sim.hurt(target, 16, n.id)
  }
  return true
}

export function walk(n: Body, dt: number, sim?: Simulation) {
  n.swing = Math.max(0, n.swing - dt)
  n.stun = Math.max(0, n.stun - dt)
  if (n.stun || !n.hp) return
  n.cooldown -= dt
  if (sim && n.aggressor && fight(sim, n)) return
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
