import { dist, facing, overlap, touchesSphere } from './math.ts'
import { nearScenery, nearby, surface } from './map.ts'
import { ballHolding, hitbox, type Body, type SceneState } from './state.ts'
import type { Simulation } from './simulation.ts'

// Use stable room order for cycling, even as players cross paths.
// Both the HUD and the server validate the requested player against this list.
export function droneTarget(
  state: SceneState,
  shooter: Body,
  targetId: number,
  cycle = false,
  eligible?: (p: Body) => boolean,
) {
  const players: Body[] = []
  for (const p of state.bodies.values()) {
    if (p.kind === 'player' && p.id !== shooter.id && p.hp > 0 && (!eligible || eligible(p))) players.push(p)
  }
  if (!players.length) return
  players.sort((a, b) => a.id - b.id)
  const current =
    players.find((p) => p.id === targetId) ??
    players.reduce((a, b) => (dist(shooter, a) <= dist(shooter, b) ? a : b))
  return cycle ? players[(players.indexOf(current) + 1) % players.length] : current
}

export function deployDrone(sim: Simulation, p: Body, targetId: number) {
  const target = droneTarget(sim, p, targetId)
  if (!target || [...sim.bodies.values()].some((b) => b.kind === 'drone' && b.owner === p.id)) return
  const d = sim.create('drone', p.x, p.y + 2.2, p.z, 1.55, 0.76, 1.55)
  d.owner = p.id
  d.target = target.id
  d.until = sim.now + 40000
  d.hp = 48
  sim.record(p.id, 'drones')
  sim.fx('horn', target)
}
export function flyDrone(sim: Simulation, d: Body, dt: number) {
  const t = sim.bodies.get(d.target)
  if (!t?.hp || t.kind !== 'player' || !sim.inputs.has(d.owner) || d.until <= sim.now) {
    sim.bodies.delete(d.id)
    return
  }
  d.yaw = facing(d, t)
  const distance = dist(d, t)
  const destination = { x: t.x, z: t.z, y: t.y + 0.25 + Math.min(6, Math.max(0, distance - 5) * 0.32) }
  const k = Math.min(1, (dt * 13) / Math.max(0.01, dist(d, destination)))
  for (const axis of ['x', 'y', 'z'] as const) d[axis] += (destination[axis] - d[axis]) * k
  const impact =
    dist(d, t) < 1.6 ||
    d.y - d.h / 2 <= surface(d.x, d.z, sim.earth, d.y) ||
    [...sim.rising.values()].some((box) => overlap(d, box)) ||
    nearScenery(d.x, d.z, 1, sim.earth).some((wall) => overlap(d, wall)) ||
    [...nearby(d.x, d.z, 1)].some((part) => !sim.removed.has(part.id) && overlap(d, part)) ||
    [...sim.bodies.values()].some(
      (b) =>
        b.id !== sim.bodies.get(d.owner)?.ride &&
        !ballHolding(sim, b) &&
        (b.pieces
          ? touchesSphere(b, d)
          : ['car', 'tank', 'boss', 'robot', 'train', 'block'].includes(b.kind) && overlap(d, hitbox(b))),
    )
  if (impact) sim.hurt(d, 999, d.owner)
}
