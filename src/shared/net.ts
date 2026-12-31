import { droneTarget } from './drones.ts'
import { panelPose, strikeTime, sweptBox } from './fall.ts'
import { landGrapple } from './grapple.ts'
import { nearby, nearScenery, parts, surface } from './map.ts'
import { add, dist, facing, type Point } from './math.ts'
import type { Simulation } from './simulation.ts'
import {
  isNetRocket,
  isRocketCar,
  isVehicle,
  NET_ROCKET,
  restrained,
  type Body,
  type Input,
  type SceneState,
} from './state.ts'
import { release } from './weapons.ts'

export function airborne(s: SceneState, p: Body) {
  if (!p.hp || p.ladder || p.grind || restrained(s, p)) return false
  // A driver's own contact flag is left over from before they boarded.
  const ride = s.bodies.get(p.ride)
  return ride ? isVehicle(ride) && !ride.grounded : !p.grounded
}

export function netTarget(s: SceneState, p: Body, i: Input) {
  return droneTarget(
    s,
    p,
    i.yaw,
    i.pitch,
    (t) =>
      airborne(s, t) && (t.airTime > 0.5 || t.grappleFlight || !!t.hook || isRocketCar(s.bodies.get(t.ride))),
  )
}

export function activeNet(s: SceneState, owner: number) {
  for (const b of s.bodies.values()) if (isNetRocket(b) && b.owner === owner) return b
}

export function launchNet(s: Simulation, p: Body, i: Input) {
  const target = netTarget(s, p, i)
  if (!target || activeNet(s, p.id)) return
  const rocket = s.create('rocket', p.x, p.y + 0.55, p.z, 0.32, 0.32, 0.32, NET_ROCKET)
  rocket.owner = p.id
  rocket.target = target.id
  rocket.until = s.now + 12_000
  rocket.cooldown = 0.09
  p.cooldown = 0.88
  rocket.pitch = Math.PI / 2
  s.record(p.id, 'launcherShots')
  s.fx('launch', rocket)
}

// Sweep the whole flight segment, including the rocket's width. A single tick
// can cover several metres and pass completely through a wall or roof.
function blocked(s: Simulation, b: Body, end: Point) {
  const to = { ...end, w: b.w, h: b.h, d: b.d }
  const path = sweptBox(b, to)
  const r = Math.max(path.w, path.d) / 2
  for (const part of nearby(path.x, path.z, r, path.y, path.h / 2))
    if (!s.removed.has(part.id) && strikeTime(b, to, part) <= 1) return true
  for (const box of nearScenery(path.x, path.z, r)) if (strikeTime(b, to, box) <= 1) return true
  for (const box of s.rising.values()) if (strikeTime(b, to, box) <= 1) return true
  for (const [id, drop] of s.falling)
    if (strikeTime(b, to, panelPose(parts[id], drop, s.toppling.get(id))) <= 1) return true
  return end.y - b.h / 2 <= surface(end.x, end.z, s.craters, end.y)
}

function capture(s: Simulation, b: Body, target: Body) {
  s.bodies.delete(b.id)
  release(s, target, false)
  // A normal dismount adds a jump and a zipline release cancels upward speed.
  // Detach directly so all three velocity components survive the catch.
  target.ride = 0
  target.hook = undefined
  landGrapple(target, s.now)
  target.grounded = false
  target.airTime = 0
  target.netUntil = 0
  s.fx('grab', target, 1, b)
}

export function flyNet(s: Simulation, b: Body, dt: number) {
  const target = s.bodies.get(b.target)
  if (!target || !airborne(s, target) || b.until <= s.now || !s.inputs.has(b.owner)) {
    s.bodies.delete(b.id)
    return
  }
  if (dt <= 0) return
  const speed = Math.max(100, Math.hypot(target.vx, target.vy, target.vz) + 45)
  const step = speed * dt
  let end: Point | undefined
  if (b.cooldown > 0) b.cooldown -= dt
  else {
    const distance = dist(b, target)
    const toward = add(target, b, -1)
    const look = Math.min(1, Math.max(step + 0.75, 10) / Math.max(distance, 0.001))
    if (!blocked(s, b, add(b, toward, look))) {
      if (distance <= step + 0.75) return capture(s, b, target)
      end = add(b, toward, step / distance)
    } else {
      // Cross a roof level until the dive to the target is clear.
      const span = Math.hypot(toward.x, toward.z)
      if (span > 0.01) {
        const flat = add(b, { ...toward, y: 0 }, Math.min(1, step / span))
        if (!blocked(s, b, flat)) end = flat
      }
    }
  }
  if (!end) {
    // Vertical launch and facade avoidance. Fizzle under a solid ceiling.
    end = { x: b.x, y: b.y + step, z: b.z }
    if (blocked(s, b, end)) {
      s.bodies.delete(b.id)
      return
    }
  }
  b.vx = (end.x - b.x) / dt
  b.vy = (end.y - b.y) / dt
  b.vz = (end.z - b.z) / dt
  b.yaw = facing(b, end)
  b.pitch = Math.atan2(b.vy, Math.hypot(b.vx, b.vz))
  Object.assign(b, end)
}
