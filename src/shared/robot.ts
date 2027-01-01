import { panelPose } from './fall.ts'
import { bounds, mapDepth, mapWidth, nearby, parts, surface } from './map.ts'
import { add, clamp, dist, facing, forward, position, rayBox, type Box, type Point } from './math.ts'
import { GRAVITY } from './physics.ts'
import type { Simulation } from './simulation.ts'
import { ballHolding, hitbox, type Body, type Power, type Robot } from './state.ts'

export const eyeHeight = 12.2
export const eyeSpacing = 0.76
export const eyeFront = 1.62

export const robotScale = 3
export const landingTime = 3000
const height = 14.2 * robotScale
const radius = 2.2 * robotScale
const altitude = 96
const attackRange = 78

function destination(s: Simulation) {
  return {
    x: bounds.west + radius + s.rng() * (mapWidth - 2 * radius),
    y: 0,
    z: bounds.north + radius + s.rng() * (mapDepth - 2 * radius),
  }
}

function landingFloor(s: Simulation, at: Point) {
  let floor = surface(at.x, at.z, s.earth, 0)
  for (const part of nearby(at.x, at.z, 0))
    if (part.building >= 0 && !s.removed.has(part.id)) floor = Math.max(floor, part.y + part.h / 2)
  return floor
}

export function spawnRobot(s: Simulation, target: Body): Robot {
  const at = destination(s)
  // Keep even a bad roll outside firing range, without an unbounded retry.
  if (Math.hypot(target.x - at.x, target.z - at.z) < attackRange + radius)
    at.z += (at.z < bounds.north + mapDepth / 2 ? 1 : -1) * (mapDepth / 2 - radius)
  const floor = landingFloor(s, at)
  const b = s.create('robot', at.x, floor + height / 2 + altitude, at.z, radius * 2, height, 3.8 * robotScale)
  b.name = 'Laser robot'
  b.yaw = facing(b, target)
  b.until = s.now + landingTime
  s.fx('launch', { ...at, y: floor })
  return { id: b.id }
}

function march(b: Body, end: Point, dt: number) {
  b.yaw = facing(b, end)
  const dir = forward(b.yaw)
  b.vx = dir.x * 12
  b.vz = dir.z * 12
  b.x = clamp(b.x + b.vx * dt, bounds.west + radius, bounds.east - radius)
  b.z = clamp(b.z + b.vz * dt, bounds.north + radius, bounds.south - radius)
}

function stomp(s: Simulation, b: Body, dt: number, owner: number) {
  // Only surfaces under the feet can support the robot. Punch through every
  // higher storey in its path and let the normal support solver handle the rest.
  const feet = b.y - height / 2
  let floor = surface(b.x, b.z, s.earth, 0)
  for (const part of nearby(b.x, b.z, radius, b.y, height / 2 + 0.1)) {
    if (s.removed.has(part.id)) continue
    const top = part.y + part.h / 2
    if (top > feet + 0.01) s.breakPart(part, 'crush', owner)
    else if (
      part.building >= 0 &&
      Math.abs(b.x - part.x) <= part.w / 2 &&
      Math.abs(b.z - part.z) <= part.d / 2
    )
      floor = Math.max(floor, top)
  }
  b.vy -= GRAVITY * dt
  b.y = Math.max(floor + height / 2, b.y + b.vy * dt)
  if (b.y === floor + height / 2) b.vy = 0
  if (s.damaged.size) s.resolveSupport()
}

export function fireLasers(s: Simulation, robot: Body, aim: Point, owner: number) {
  // Pierce the whole segment from each eye. Group nearby impacts so adjoining
  // panels and the two beams don't multiply blast damage on a single contact.
  const hits = [aim]
  for (const side of [-1, 1]) {
    const eye = add(
      add(robot, forward(robot.yaw), eyeFront * robotScale),
      forward(robot.yaw + Math.PI / 2),
      side * eyeSpacing * robotScale,
    )
    eye.y += eyeHeight * robotScale - robot.h / 2
    const beam = add(aim, eye, -1)
    function strike(box: Box) {
      const t = rayBox(eye, beam, box, 1)
      if (!Number.isFinite(t)) return false
      const at = add(eye, beam, t)
      if (!hits.some((hit) => dist(hit, at) < 3.5)) hits.push(at)
      return at
    }
    const middle = add(eye, beam, 0.5)
    const reach = Math.max(Math.abs(beam.x), Math.abs(beam.z)) / 2
    for (const hit of s.earth.transit.targets(middle.x, middle.z, reach)) {
      const impact = strike(hit)
      if (impact) s.breakTransit(hit, owner, impact)
    }
    for (const part of nearby(middle.x, middle.z, reach, middle.y, Math.abs(beam.y) / 2))
      if (!s.removed.has(part.id) && strike(part)) s.breakPart(part, 'blast', owner)
    for (const [id, drop] of s.falling)
      if (strike(panelPose(parts[id], drop, s.toppling.get(id)))) s.stopFall(id)
    for (const b of s.bodies.values()) {
      if (b === robot || b.ride || ballHolding(s, b)) continue
      strike(hitbox(b))
    }
  }
  for (const at of hits) s.explode(at, 4.6, owner, 0.22, robot.id)
}

function acquire(s: Simulation, power: Power, b: Body) {
  let next: Body | undefined
  let range = Infinity
  for (const p of s.players()) {
    if (!p.hp) continue
    const d = Math.hypot(p.x - b.x, p.z - b.z)
    if (d < range) {
      next = p
      range = d
    }
  }
  const id = next?.id ?? 0
  if (id !== power.target) {
    power.target = id
    const robot = power.robot!
    robot.aim = robot.lock = robot.pulse = undefined
    b.until = s.now
  }
  return next
}

export function updateRobot(s: Simulation, power: Power, robot: Robot, dt: number) {
  const b = s.bodies.get(robot.id)
  if (!b) return
  if (!b.grounded) {
    // Braking thrusters slow the descent to zero vertical speed at touchdown.
    const remaining = Math.max(0, (b.until - s.now) / landingTime)
    const floor = landingFloor(s, b)
    b.y = floor + height / 2 + altitude * remaining ** 2
    if (remaining) {
      b.vy = (-2 * altitude * remaining * 1000) / landingTime
      return
    }
    b.vy = 0
    b.grounded = true
    s.fx('debris', { x: b.x, y: floor, z: b.z }, 3, undefined, 'crash_heavy')
  }
  b.vx = b.vz = 0
  pursue(s, power, robot, b, dt)
  stomp(s, b, dt, power.owner)
}

function pursue(s: Simulation, power: Power, robot: Robot, b: Body, dt: number) {
  const current = s.bodies.get(power.target)
  // Finish a committed sweep even if a closer player runs past.
  const target = robot.lock && current?.hp ? current : acquire(s, power, b)
  if (!target) {
    if (!robot.destination || Math.hypot(b.x - robot.destination.x, b.z - robot.destination.z) < 2)
      robot.destination = destination(s)
    return march(b, robot.destination, dt)
  }
  const range = Math.hypot(target.x - b.x, target.z - b.z)
  if (range > attackRange) {
    robot.aim = robot.lock = undefined
    b.until = s.now
    return march(b, target, dt)
  }
  const elapsed = s.now - b.until
  const sweep = (elapsed % 3400) - 1600
  if (sweep < 0 || sweep >= 1500) {
    robot.aim = robot.lock = undefined
    if (range > 16) march(b, target, dt)
    else b.yaw = facing(b, target)
    return
  }
  // Lock the pass before firing so a moving player can dodge it.
  robot.lock ??= position(target)
  const aim = add(robot.lock, forward(facing(b, robot.lock) + Math.PI / 2), (sweep / 1500 - 0.5) * 24)
  const floor = surface(aim.x, aim.z, s.earth, aim.y)
  if (aim.y < floor + 2) aim.y = floor + 0.12
  b.yaw = facing(b, aim)
  robot.aim = aim
  const pulse = Math.floor(elapsed / 130)
  if (pulse === robot.pulse) return
  robot.pulse = pulse
  // The collector's normal self-damage immunity must not protect them once hunted.
  fireLasers(s, b, aim, target.id === power.owner ? b.id : power.owner)
  if (!target.hp) acquire(s, power, b)
}
