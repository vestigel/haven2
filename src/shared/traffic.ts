import { buriedRamp, nearScenery, nearby, wedges } from './map.ts'
import { add, clamp, facing, forward, mix, overlap, rayBox, type Box, type Point } from './math.ts'
import { drive, velocity } from './physics.ts'
import { CAR_HEIGHT, crushed, isVehicle, hitbox, body, type Body, type SceneState } from './state.ts'

// Clockwise loops keep opposing traffic on the right. Avoid the open cut,
// the level crossing and the ramps that span an entire lane.
function circuit(west: number, north: number, east: number, south: number) {
  const lane = 2.85
  return [
    { x: west + lane, z: north + lane, y: 0 },
    { x: east - lane, z: north + lane, y: 0 },
    { x: east - lane, z: south - lane, y: 0 },
    { x: west + lane, z: south - lane, y: 0 },
  ]
}
export const circuits = [
  circuit(-318, -255, -159, -141),
  circuit(-159, -255, 0, -141),
  circuit(-318, -141, -212, -25),
  circuit(-212, -84, -106, -25),
  circuit(-318, -25, -159, 87),
  circuit(-159, -25, 0, 32),
  circuit(-159, 32, 0, 87),
]

export function trafficCar(id: number, route: number, leg: number, fraction: number, style: number) {
  const path = circuits[route]
  const start = path[leg],
    next = (leg + 1) % path.length,
    end = path[next]
  const car = body(
    id,
    'car',
    mix(start.x, end.x, fraction),
    0.74,
    mix(start.z, end.z, fraction),
    2,
    CAR_HEIGHT,
    4.45,
    style,
  )
  car.yaw = facing(start, end)
  car.source = route
  // Zero means a player has taken the wheel, even after they park and get out.
  car.target = next + 1
  return car
}

// Only the simulation needs a driver's short-term decisions. Clients receive
// the resulting motion, and a replacement vehicle starts with a fresh driver.
type Driver = {
  stalled: number
  panic: number
  side: number
  pass?: { origin: Point; heading: Point; reverse: number; time: number }
}
const drivers = new WeakMap<Body, Driver>()
function driver(car: Body) {
  let d = drivers.get(car)
  if (!d) {
    d = { stalled: 0, panic: 0, side: 0 }
    drivers.set(car, d)
  }
  return d
}
export function resetDriver(car: Body) {
  drivers.delete(car)
}

// A shot that hits or just misses traffic scares the driver. Stop at the
// actual impact point so a bullet stopped by a wall can't cross the street.
export function scareTraffic(s: SceneState, from: Point, to: Point) {
  const shot = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }
  for (const b of s.bodies.values()) {
    if (b.kind !== 'car' || !b.target || !b.hp || b.holder) continue
    const box = hitbox(b)
    box.w += 1.6
    box.d += 1.6
    box.h += 1
    if (rayBox(from, shot, box, 1) <= 1) driver(b).panic = 4
  }
}

function obstacles(car: Body, s: SceneState) {
  const boxes: Box[] = nearScenery(car.x, car.z, 16, s.earth)
  for (const part of nearby(car.x, car.z, 16, car.y, 0.6)) if (!s.removed.has(part.id)) boxes.push(part)
  for (const r of wedges)
    if (!buriedRamp(s.earth, r)) boxes.push({ ...r, y: r.base + r.height / 2, h: r.height })
  for (const b of s.bodies.values()) {
    if (
      b === car ||
      crushed(b) ||
      b.ride ||
      b.holder ||
      Math.abs(b.x - car.x) > 20 ||
      Math.abs(b.z - car.z) > 20
    )
      continue
    if (
      isVehicle(b) ||
      b.kind === 'block' ||
      b.kind === 'train' ||
      b.kind === 'player' ||
      b.kind === 'npc' ||
      b.kind === 'boss'
    )
      boxes.push(hitbox(b))
  }
  return boxes
}

// Back away to give the front wheels room, then follow a parallel line
// until the whole car has cleared the obstruction. Check both passing lanes.
function planPass(car: Body, s: SceneState, d: Driver, heading: Point) {
  const boxes = obstacles(car, s)
  const right = { x: -heading.z, y: 0, z: heading.x }
  const clearance = (side: number) => {
    const center = add(car, right, side * 4.3)
    const lane = { ...center, w: 3.2, h: 1.2, d: 3.2 }
    for (let t = -3; t <= 12; t += 1.5) {
      Object.assign(lane, add(center, heading, t))
      if (boxes.some((box) => overlap(lane, box))) return t
    }
    return 14
  }
  const left = clearance(-1),
    rightGap = clearance(1)
  d.side = left === rightGap ? -(d.side || 1) : left > rightGap ? -1 : 1
  const behind = {
    ...add(car, heading, -5.5),
    w: 3 + 5 * Math.abs(heading.x),
    h: 1.2,
    d: 3 + 5 * Math.abs(heading.z),
  }
  d.pass = {
    origin: { x: car.x, y: car.y, z: car.z },
    heading,
    reverse: boxes.some((b) => overlap(behind, b)) ? 0 : 1.35,
    time: 0,
  }
  d.stalled = 0
}

export function cruise(car: Body, s: SceneState, dt: number, contacts?: readonly Body[]) {
  if (!car.hp || !car.grounded) return
  const d = driver(car)
  const path = circuits[car.source]
  let end = path[car.target - 1]
  const distance = (p: Point) => Math.hypot(car.x - p.x, car.z - p.z)
  if (distance(end) < 6) {
    car.target = (car.target % path.length) + 1
    end = path[car.target - 1]
  }
  const start = path[(car.target + path.length - 2) % path.length]
  const dir = forward(car.yaw)
  const speed = velocity(car)
  d.stalled = speed < 2 ? d.stalled + dt : 0
  if (d.stalled > 1 && !car.tires) planPass(car, s, d, forward(facing(start, end)))

  // Aim a few metres ahead on the lane to recover after a sideswipe.
  let aim = {
    x: start.x === end.x ? end.x : car.x + clamp(end.x - car.x, -6, 6),
    z: start.z === end.z ? end.z : car.z + clamp(end.z - car.z, -6, 6),
    y: 0,
  }
  if (d.pass) {
    const pass = d.pass
    pass.time += dt
    if (pass.reverse > 0) {
      pass.reverse -= dt
      d.stalled = 0
      drive(car, speed < 6 ? -0.8 : 0, -d.side * 0.32, false, dt)
      return
    }
    const { heading, origin } = pass
    const progress = (car.x - origin.x) * heading.x + (car.z - origin.z) * heading.z
    if (progress > 11 || pass.time > 5) d.pass = undefined
    else aim = add(add(origin, heading, progress + 4), { x: -heading.z, y: 0, z: heading.x }, 4.3 * d.side)
  }
  const turn = facing(car, aim) - car.yaw
  let steer = clamp(2.5 * Math.atan2(Math.sin(turn), Math.cos(turn)), -1, 1)
  let desired = d.pass || distance(end) < 14 || Math.abs(steer) > 0.6 ? 7 : 11
  if (d.panic > 0) {
    d.panic = Math.max(0, d.panic - dt)
    const swerve = Math.sin(car.id + d.panic * 5) * Math.min(1, d.panic)
    steer = clamp(steer * 0.6 + swerve * 0.95, -1, 1)
    desired = 24
  } else if (!d.pass) {
    for (const b of contacts ?? s.bodies.values()) {
      if (
        b === car ||
        crushed(b) ||
        b.ride ||
        b.holder ||
        Math.abs(car.y - b.y) > 2 ||
        Math.abs(car.x - b.x) > 14
      )
        continue
      if (!isVehicle(b) && b.kind !== 'boss' && b.kind !== 'block' && b.kind !== 'player' && b.kind !== 'npc')
        continue
      const dx = b.x - car.x,
        dz = b.z - car.z
      const ahead = dx * dir.x + dz * dir.z
      if (ahead <= 0 || ahead > 14 || Math.abs(dx * dir.z - dz * dir.x) > 2.1) continue
      desired = Math.min(desired, Math.max(0, (ahead - (isVehicle(b) ? 5 : 3)) * 1.4))
    }
  }
  const along = car.vx * dir.x + car.vz * dir.z
  drive(car, clamp((desired - along) * 0.4, 0, 1), steer, along > desired + 0.3, dt)
}
