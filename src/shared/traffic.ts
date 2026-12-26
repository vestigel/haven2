import { clamp, facing, forward, mix, type Point } from './math.ts'
import { drive, velocity } from './physics.ts'
import { CAR_HEIGHT, crushed, isVehicle, body, type Body, type SceneState } from './state.ts'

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

export function cruise(car: Body, s: SceneState, dt: number) {
  if (!car.hp || !car.grounded) return
  const path = circuits[car.source]
  let end = path[car.target - 1]
  const distance = (p: Point) => Math.hypot(car.x - p.x, car.z - p.z)
  if (distance(end) < 6) {
    car.target = (car.target % path.length) + 1
    end = path[car.target - 1]
  }
  // Aim a few metres ahead on the lane to recover after a sideswipe.
  const start = path[(car.target + path.length - 2) % path.length]
  const aim = {
    x: start.x === end.x ? end.x : car.x + clamp(end.x - car.x, -6, 6),
    z: start.z === end.z ? end.z : car.z + clamp(end.z - car.z, -6, 6),
    y: 0,
  }
  const turn = facing(car, aim) - car.yaw
  const steer = clamp(2.5 * Math.atan2(Math.sin(turn), Math.cos(turn)), -1, 1)
  const dir = forward(car.yaw)
  let speed = distance(end) < 14 || Math.abs(steer) > 0.6 ? 7 : 11
  for (const b of s.bodies.values()) {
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
    speed = Math.min(speed, Math.max(0, (ahead - (isVehicle(b) ? 5 : 3)) * 1.4))
  }
  drive(car, clamp((speed - velocity(car)) * 0.4, 0, 1), steer, velocity(car) > speed + 0.3, dt)
}
