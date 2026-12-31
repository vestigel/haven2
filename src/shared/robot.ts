import { panelPose } from './fall.ts'
import { bounds, nearby, parts, surface } from './map.ts'
import { add, dist, facing, forward, position, rayBox, type Box, type Point } from './math.ts'
import type { Simulation } from './simulation.ts'
import { ballHolding, hitbox, powerDuration, type Body, type Power, type Robot } from './state.ts'

export const eyeHeight = 12.2
export const eyeSpacing = 0.76
export const eyeFront = 1.62

function open(s: Simulation, p: Point) {
  if (p.x < bounds.west + 3 || p.x > bounds.east - 3 || p.z < bounds.north + 3 || p.z > bounds.south - 3)
    return false
  for (const part of nearby(p.x, p.z, 2.6, p.y + 7, 6.5)) if (!s.removed.has(part.id)) return false
  return true
}

export function spawnRobot(s: Simulation, target: Body): Robot {
  // Prefer a clear stretch of road in the target's field of view.
  for (let i = 0; i < 48; i++) {
    const at = add(target, forward(target.yaw + i * 2.4), 25 + (i % 4) * 4)
    at.y = surface(at.x, at.z, s.craters, target.y)
    if (open(s, at)) return { ...at, yaw: facing(at, target) }
  }
  return { ...position(target), y: target.y + 4, yaw: target.yaw }
}

export function fireLasers(s: Simulation, robot: Robot, aim: Point, owner: number) {
  // Pierce the whole segment from each eye. Group nearby impacts so adjoining
  // panels and the two beams don't multiply blast damage on a single contact.
  const hits = [aim]
  for (const side of [-1, 1]) {
    const eye = add(
      add(robot, forward(robot.yaw), eyeFront),
      forward(robot.yaw + Math.PI / 2),
      side * eyeSpacing,
    )
    eye.y += eyeHeight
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
      if (b.ride || ballHolding(s, b)) continue
      strike(hitbox(b))
    }
  }
  for (const at of hits) s.explode(at, 4.6, owner, 0.22)
}

export function updateRobot(s: Simulation, power: Power, robot: Robot, dt: number) {
  const target = s.bodies.get(power.target)!
  const elapsed = s.now - (power.until - powerDuration.robot)
  const sweep = (elapsed % 3400) - 1600
  if (!target.hp) {
    robot.aim = robot.lock = undefined
    return
  }
  // A respawn can move the target across the island, even mid-sweep.
  // Reacquire nearby before casting a new pair of rays through the city.
  const range = Math.hypot(target.x - robot.x, target.z - robot.z)
  if (!robot.lock && range > 78) Object.assign(robot, spawnRobot(s, target))
  if (sweep < 0 || sweep >= 1500) {
    robot.aim = robot.lock = undefined
    robot.yaw = facing(robot, target)
    const at = add(robot, forward(robot.yaw), Math.min(16 * dt, Math.max(0, range - 21)))
    at.y = surface(at.x, at.z, s.craters, target.y)
    if (open(s, at)) Object.assign(robot, at)
    return
  }
  // Lock the pass before firing so a moving player can dodge it.
  robot.lock ??= position(target)
  const aim = add(robot.lock, forward(facing(robot, robot.lock) + Math.PI / 2), (sweep / 1500 - 0.5) * 24)
  const floor = surface(aim.x, aim.z, s.craters, aim.y)
  if (aim.y < floor + 2) aim.y = floor + 0.12
  robot.yaw = facing(robot, aim)
  robot.aim = aim
  const pulse = Math.floor(elapsed / 130)
  if (pulse === robot.pulse) return
  robot.pulse = pulse
  fireLasers(s, robot, aim, power.owner)
}
