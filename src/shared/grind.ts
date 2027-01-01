import type { Transit } from './transit.ts'
import { panelPose, strikeTime, sweptBox } from './fall.ts'
import { landGrapple } from './grapple.ts'
import { loop, nearby, parts, railHeight, railOffset, railPose, railSamples } from './map.ts'
import { dist, mix, type Box } from './math.ts'
import { impulse } from './physics.ts'
import type { Simulation } from './simulation.ts'
import { ballHolding, GRIND_SPEED, hitbox, type Body } from './state.ts'

// Shared by the hand prompt and the server. A normal jump peaks about two
// metres above the bed. Check feet against the rail, including below the city.
export function grindTarget(p: Body, transit?: Transit): Body['grind'] {
  if (!p.hp || p.ride || p.ladder || p.held || p.grind) return
  let nearest = -1,
    best = 2 ** 2
  for (let d = 0; d < railSamples.length; d++) {
    const r = railSamples[d]
    if (Math.abs(p.x - r.x) > 2 || Math.abs(p.y - p.h / 2 - r.y) > 2.6) continue
    const gap = (p.x - r.x) ** 2 + (p.z - r.z) ** 2
    if (gap < best) {
      nearest = d
      best = gap
    }
  }
  if (nearest < 0) return
  // Project along the tangent to avoid snapping a half-metre back on entry.
  const r = railSamples[nearest]
  const distance = nearest + (p.x - r.x) * Math.sin(r.yaw) - (p.z - r.z) * Math.cos(r.yaw)
  if (transit?.gap(distance)) return
  const pose = railPose(distance)
  const across = (p.x - pose.x) * Math.cos(pose.yaw) + (p.z - pose.z) * Math.sin(pose.yaw)
  const feet = p.y - p.h / 2 - pose.y
  if (Math.abs(across) > 1.85 || feet < -0.35 || feet > 2.1) return
  const direction = Math.cos(p.yaw - pose.yaw) < 0 ? -1 : 1
  return { distance, direction, side: across < -0.01 ? -1 : 1 }
}

export function grind(p: Body, dt: number, transit: Transit) {
  const g = p.grind!
  const speed = GRIND_SPEED * g.direction
  if (transit.gap(g.distance, g.distance + speed * dt)) {
    p.grind = undefined
    return
  }
  g.distance = (g.distance + speed * dt + loop) % loop
  const r = railPose(g.distance)
  const offset = g.side * railOffset
  p.x = r.x + offset * Math.cos(r.yaw)
  p.z = r.z + offset * Math.sin(r.yaw)
  p.y = r.y + offset * Math.tan(r.roll) + railHeight + p.h / 2
  p.vx = speed * Math.sin(r.yaw)
  p.vz = -speed * Math.cos(r.yaw)
  p.vy = speed * Math.tan(r.pitch)
  p.grounded = false
}

// A carriage may still overlap for several ticks after a sideways launch.
const ejected = new WeakMap<Body, number>()
export function clearingTrack(p: Body, now: number) {
  return (ejected.get(p) ?? 0) > now
}

// Only record nearby motion when someone is grinding or about to grab a rail.
export function grindStarts(sim: Simulation) {
  const riders = [...sim.players()].filter((p) => p.grind || sim.inputs.get(p.id)?.use)
  if (!riders.length) return
  const starts = new Map<Body, Box>()
  for (const b of sim.bodies.values()) {
    // Allow for a carriage half-length and up to eight metres of relative motion.
    if (!riders.some((p) => Math.abs(p.x - b.x) < 16 && Math.abs(p.z - b.z) < 16)) continue
    const { x, y, z, w, h, d } = hitbox(b)
    starts.set(b, { x, y, z, w, h, d })
  }
  return starts
}

// Sweep from the chosen rail to the middle of the bed. This catches low
// obstacles between the rails while leaving the other rail clear.
function lane(box: Box, distance: number) {
  const r = railPose(distance)
  return sweptBox(box, { x: r.x, y: r.y + box.h / 2, z: r.z, w: box.w, h: box.h, d: box.d })
}

export function resolveGrinds(sim: Simulation, starts: Map<Body, Box>, dt: number) {
  // Exclude teleports such as respawns and a train returning to the rails.
  function previous(b: Body, box: Box) {
    const start = starts.get(b)
    return start && dist(start, box) < 8 ? start : box
  }
  for (const p of sim.players()) {
    const g = p.grind
    if (!g) continue
    const start = previous(p, p)
    const to = lane(p, g.distance)
    const from = start === p ? to : lane(start, g.distance - g.direction * GRIND_SPEED * dt)
    const path = sweptBox(from, to)
    const hit: { time: number; other?: Body } = { time: Infinity }
    function check(box: Box, b?: Body) {
      const t = strikeTime(from, to, b ? previous(b, box) : box, box)
      if (t < hit.time) {
        hit.time = t
        hit.other = b
      }
    }
    for (const part of nearby(path.x, path.z, Math.max(path.w, path.d) / 2, path.y, path.h / 2))
      if (!sim.removed.has(part.id)) check(part)
    for (const box of sim.rising.values()) check(box)
    for (const [id, drop] of sim.falling) check(panelPose(parts[id], drop, sim.toppling.get(id)))
    for (const b of starts.keys()) {
      if (b === p || b.ride || !sim.bodies.has(b.id) || b.holder === p.id || ballHolding(sim, b)) continue
      if (b.kind === 'player' && !b.hp) continue
      if ((b.kind === 'rocket' && b.owner === p.id) || (b.kind === 'bomb' && b.target === p.id)) continue
      check(hitbox(b), b)
    }
    if (hit.time > 1) continue

    function launch(player: Body, yaw: number) {
      const start = previous(player, player)
      for (const axis of ['x', 'y', 'z'] as const) player[axis] = mix(start[axis], player[axis], hit.time)
      player.grind = undefined
      player.ladder = 0
      landGrapple(player, sim.now)
      player.vx = player.vz = 0
      impulse(player, yaw, 17, 11)
      ejected.set(player, sim.now + 600)
    }
    const side = railPose(g.distance).yaw + (g.side * Math.PI) / 2
    launch(p, side)
    if (hit.other?.kind === 'player' && !hit.other.netUntil) launch(hit.other, side + Math.PI)
    sim.fx('hit', p)
  }
}
