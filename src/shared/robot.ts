import { panelPose } from './fall.ts'
import { bounds, nearby, parts, surface } from './map.ts'
import { add, dist, facing, forward, position, rayBox, type Box, type Point } from './math.ts'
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

function open(s: Simulation, p: Point) {
  if (
    p.x < bounds.west + radius ||
    p.x > bounds.east - radius ||
    p.z < bounds.north + radius ||
    p.z > bounds.south - radius
  )
    return false
  for (const part of nearby(p.x, p.z, radius, p.y + height / 2, height / 2))
    if (!s.removed.has(part.id)) return false
  return true
}

function approach(s: Simulation, b: Body, target: Body) {
  // Prefer a clear stretch of road in the target's field of view.
  for (let i = 0; i < 72; i++) {
    const at = add(target, forward(target.yaw + i * 2.4), 46 + (i % 5) * 4)
    at.y = surface(at.x, at.z, s.craters, 0)
    if (!open(s, at)) continue
    Object.assign(b, at)
    break
  }
  const floor = surface(b.x, b.z, s.craters, 0)
  b.y = floor + height / 2 + altitude
  b.yaw = facing(b, target)
  b.grounded = false
  b.until = s.now + landingTime
  s.fx('launch', { x: b.x, y: floor, z: b.z })
}

export function spawnRobot(s: Simulation, target: Body): Robot {
  const b = s.create('robot', target.x, target.y, target.z, radius * 2, height, 3.8 * robotScale)
  b.name = 'Laser robot'
  approach(s, b, target)
  return { id: b.id }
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
      return true
    }
    const middle = add(eye, beam, 0.5)
    for (const part of nearby(
      middle.x,
      middle.z,
      Math.max(Math.abs(beam.x), Math.abs(beam.z)) / 2,
      middle.y,
      Math.abs(beam.y) / 2,
    ))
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

function retarget(s: Simulation, power: Power, b: Body) {
  let next: Body | undefined
  for (const p of s.players()) {
    if (!p.hp || p.id === power.owner) continue
    if (!next || dist(b, p) < dist(b, next)) next = p
  }
  const owner = s.bodies.get(power.owner)
  if (!next && owner?.hp) next = owner
  power.target = next?.id ?? 0
  const robot = power.robot!
  robot.aim = robot.lock = robot.pulse = undefined
  if (b.grounded) b.until = s.now
  return next
}

export function updateRobot(s: Simulation, power: Power, robot: Robot, dt: number) {
  const b = s.bodies.get(robot.id)
  if (!b) return
  let target = s.bodies.get(power.target)
  if (!target?.hp) target = retarget(s, power, b)
  const elapsed = s.now - b.until
  if (!b.grounded) {
    // Braking thrusters slow the descent to zero vertical speed at touchdown.
    const remaining = Math.max(0, -elapsed / landingTime)
    const floor = surface(b.x, b.z, s.craters, 0)
    b.y = floor + height / 2 + altitude * remaining ** 2
    if (remaining) {
      b.vy = (-2 * altitude * remaining * 1000) / landingTime
      return
    }
    b.vy = 0
    b.grounded = true
    s.fx('debris', { x: b.x, y: floor, z: b.z }, 3, undefined, 'crash_heavy')
  }
  if (!target) return
  const range = Math.hypot(target.x - b.x, target.z - b.z)
  if (!robot.lock && range > 78) {
    robot.pulse = undefined
    return approach(s, b, target)
  }
  const sweep = (elapsed % 3400) - 1600
  if (sweep < 0 || sweep >= 1500) {
    robot.aim = robot.lock = undefined
    b.yaw = facing(b, target)
    const at = add(b, forward(b.yaw), Math.min(16 * dt, Math.max(0, range - 38)))
    at.y = surface(at.x, at.z, s.craters, 0)
    if (open(s, at)) Object.assign(b, at, { y: at.y + height / 2 })
    return
  }
  // Lock the pass before firing so a moving player can dodge it.
  robot.lock ??= position(target)
  const aim = add(robot.lock, forward(facing(b, robot.lock) + Math.PI / 2), (sweep / 1500 - 0.5) * 24)
  const floor = surface(aim.x, aim.z, s.craters, aim.y)
  if (aim.y < floor + 2) aim.y = floor + 0.12
  b.yaw = facing(b, aim)
  robot.aim = aim
  const pulse = Math.floor(elapsed / 130)
  if (pulse === robot.pulse) return
  robot.pulse = pulse
  // The collector's normal self-damage immunity must not protect them once hunted.
  fireLasers(s, b, aim, target.id === power.owner ? b.id : power.owner)
  if (!target.hp) retarget(s, power, b)
}
