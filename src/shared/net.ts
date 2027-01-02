import { underwater } from './earth.ts'
import { droneTarget } from './drones.ts'
import { panelPose, strikeTime, sweptBox } from './fall.ts'
import { landGrapple } from './grapple.ts'
import { nearby, nearScenery, parts, surface } from './map.ts'
import { add, clamp, dist, facing, forward, type Point } from './math.ts'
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
  return ride ? isVehicle(ride) && !ride.grounded : !p.grounded && !underwater(s.earth, p)
}

export function netTarget(s: SceneState, p: Body, i: Input, cycle = false) {
  return droneTarget(
    s,
    p,
    i.targetId,
    cycle,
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
  // Keep the launch in view even when aiming down at the street.
  rocket.yaw = i.yaw
  rocket.pitch = clamp(i.pitch, 0.18, 1.2)
  // Launch from the right shoulder unless the barrel would pierce a wall.
  const shoulder = add(rocket, forward(i.yaw + Math.PI / 2), 0.37)
  const muzzle = add(shoulder, forward(rocket.yaw, rocket.pitch), 0.9)
  if (!blocked(s, rocket, muzzle)) Object.assign(rocket, muzzle)
  rocket.owner = p.id
  rocket.target = target.id
  rocket.until = s.now + 20_000
  rocket.cooldown = 0.5
  p.cooldown = 0.88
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
  for (const box of nearScenery(path.x, path.z, r, s.earth)) if (strikeTime(b, to, box) <= 1) return true
  for (const box of s.rising.values()) if (strikeTime(b, to, box) <= 1) return true
  for (const [id, drop] of s.falling)
    if (strikeTime(b, to, panelPose(parts[id], drop, s.toppling.get(id))) <= 1) return true
  return end.y - b.h / 2 <= surface(end.x, end.z, s.earth, end.y)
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

// Limit the turn in 3D, including launch and obstacle avoidance. Independent
// yaw/pitch clamps still allow a snap across the vertical or a sharp diagonal.
export const netTurnRate = (150 * Math.PI) / 180
function steer(direction: Point, goal: Point, limit: number) {
  const dot = clamp(direction.x * goal.x + direction.y * goal.y + direction.z * goal.z, -1, 1)
  if (Math.acos(dot) <= limit) return goal
  let tangent = add(goal, direction, -dot)
  let length = Math.hypot(tangent.x, tangent.y, tangent.z)
  if (length < 1e-8) {
    // An exact reversal has no preferred turn plane.
    tangent =
      Math.abs(direction.y) < 0.9
        ? { x: -direction.z, y: 0, z: direction.x }
        : { x: 0, y: -direction.z, z: direction.y }
    length = Math.hypot(tangent.x, tangent.y, tangent.z)
  }
  const scale = Math.cos(limit)
  const along = { x: direction.x * scale, y: direction.y * scale, z: direction.z * scale }
  return add(along, tangent, Math.sin(limit) / length)
}

export function flyNet(s: Simulation, b: Body, dt: number) {
  const target = s.bodies.get(b.target)
  if (!target || !airborne(s, target) || b.until <= s.now || !s.inputs.has(b.owner)) {
    s.bodies.delete(b.id)
    return
  }
  if (dt <= 0) return
  const distance = dist(b, target)
  const toward = add(target, b, -1)
  const horizontal = Math.hypot(toward.x, toward.z)
  const up = { x: 0, y: 1, z: 0 }
  const previous = Math.hypot(b.vx, b.vy, b.vz)
  const direction = previous
    ? { x: b.vx / previous, y: b.vy / previous, z: b.vz / previous }
    : forward(b.yaw, b.pitch)
  const targetSpeed = Math.hypot(target.vx, target.vy, target.vz)
  // A slower launch gives the rocket room to bank at close range.
  const speed = Math.max(targetSpeed + 6, clamp(previous + 18 * dt, 12, 82))
  // Fly straight for the first 0.2 seconds of the half-second arming delay.
  let goal = direction
  if (b.cooldown <= 0.3 + 1e-8 && distance > 0) {
    goal = up
    const direct = { x: toward.x / distance, y: toward.y / distance, z: toward.z / distance }
    const ahead = Math.min(distance, Math.max(10, speed * dt, speed / netTurnRate))
    if (!blocked(s, b, add(b, direct, ahead))) goal = direct
    else if (horizontal > 0.01) {
      // Hold altitude over a roof. Beside a facade climb until there's room to turn.
      const flat = forward(facing(b, target))
      if (!blocked(s, b, add(b, flat, Math.min(ahead, horizontal)))) goal = flat
    }
  }
  b.cooldown = Math.max(0, b.cooldown - dt)
  const course = steer(direction, goal, netTurnRate * dt)
  // Ease off the throttle while banking. Accelerating through a continuous
  // turn grows the radius so quickly that even stationary targets escape.
  const banking = dist(direction, goal) > 0.18
  const step = (banking ? Math.max(targetSpeed + 3, previous - 30 * dt, 12) : speed) * dt
  const end = add(b, course, step)
  // Only catch along the path actually flown. A target behind a turning
  // missile can be within a tick's travel and still be well outside the net.
  const along = clamp(toward.x * course.x + toward.y * course.y + toward.z * course.z, 0, step)
  if (!b.cooldown && dist(add(b, course, along), target) <= 0.75 && !blocked(s, b, target))
    return capture(s, b, target)
  if (blocked(s, b, end)) {
    s.bodies.delete(b.id)
    return
  }
  b.vx = (end.x - b.x) / dt
  b.vy = (end.y - b.y) / dt
  b.vz = (end.z - b.z) / dt
  b.yaw = facing(b, end)
  b.pitch = Math.atan2(b.vy, Math.hypot(b.vx, b.vz))
  Object.assign(b, end)
}
