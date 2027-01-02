import { touchesLava, waterLevel, type Earth } from './earth.ts'
import { followBomb, stick, stickFace } from './bombs.ts'
import { clamp, mix, forward, overlap, type Box } from './math.ts'
import { inTunnel, onStairs, onTrack, tunnel } from './subway.ts'
import {
  bridgeBottom,
  buriedRamp,
  intactBridge,
  wadingFloor,
  nearScenery,
  bounds,
  nearby,
  roofHatches,
  surface,
  wedges,
  stairSteps,
} from './map.ts'
import {
  ballHolding,
  crushed,
  isRocketCar,
  isSpeedCar,
  isVehicle,
  hitbox,
  powerOn,
  restrained,
  TRAIN_AXLE,
  MOVE_SCALE,
  type Body,
  type Input,
  type SceneState,
} from './state.ts'

export const GRAVITY = 19
// The held jump binding also drives the brake/boost input on touch. Use
// pitch outside a small dead zone so level swimming works at the default aim.
export function swim(p: Body, i: Input, earth: Earth, dt: number) {
  if (p.y >= 0) return false
  const level = waterLevel(earth, p.x, p.z, p.y)
  if (level <= p.y) return false
  const up = i.brake || i.jump
  const pitch = up || Math.abs(i.pitch) < 0.25 ? 0 : i.pitch
  const dir = forward(i.yaw, pitch),
    right = forward(i.yaw + Math.PI / 2)
  const speed = (i.sprint ? 6.5 : 4.6) / Math.max(1, Math.hypot(i.move, i.strafe))
  const drag = 1 - Math.exp(-7 * dt)
  p.vx = mix(p.vx, (dir.x * i.move + right.x * i.strafe) * speed, drag)
  p.vz = mix(p.vz, (dir.z * i.move + right.z * i.strafe) * speed, drag)
  // Tread water with the head above the surface. Letting go underwater
  // gives a gentle ascent, while held jump swims up at full speed.
  const vertical = dir.y * i.move * speed
  const lift = up ? 5.5 : vertical || (i.move || i.strafe ? 0 : 1.3)
  const vy = Math.min(lift, (level - 0.38 - p.y) * 5)
  p.vy = mix(p.vy, vy, drag) + GRAVITY * dt
  return true
}

export function velocity(b: Body) {
  return Math.hypot(b.vx, b.vz)
}
export function impulse(b: Body, yaw: number, speed: number, up: number) {
  if (b.kind === 'robot' || b.netUntil) return
  b.vx += Math.sin(yaw) * speed
  b.vz -= Math.cos(yaw) * speed
  b.vy = up
  b.grounded = false
}
// Resolve velocity into a rotating wheel frame. Grip, rolling drag and steering
// act only through the contact patch. A flat disables steering. Impacts can still spin the chassis.
export function drive(b: Body, gas: number, steer: number, brake: boolean, dt: number, ice = false) {
  if (!b.grounded || b.hp <= 0) return
  if (b.kind === 'tank') {
    b.yaw += steer * dt * 1.28
    const dir = forward(b.yaw)
    const speed = mix(
      b.vx * dir.x + b.vz * dir.z,
      brake ? 0 : gas * (gas > 0 ? 19 : 10),
      dt * (brake ? 6 : 1.2),
    )
    b.vx = mix(b.vx, dir.x * speed, ice ? 0.16 : 1)
    b.vz = mix(b.vz, dir.z * speed, ice ? 0.16 : 1)
    return
  }
  if (b.tires) steer = 0
  const f = forward(b.yaw),
    side = forward(b.yaw + Math.PI / 2)
  const flats = [1, 2, 4, 8].map((mask) => Number(!!(b.tires & mask)))
  const left = flats[0] + flats[2],
    right = flats[1] + flats[3],
    traction = 1 - (left + right) * 0.18
  // Evaluate power and drag in the original speed range so the whole
  // acceleration curve scales, including its drag-limited top speed.
  let speed = (b.vx * f.x + b.vz * f.z) / MOVE_SCALE
  const slip = b.vx * side.x + b.vz * side.z
  const fast = isSpeedCar(b)
  const power = speed * gas < 0 ? 27 : gas > 0 ? (fast ? 46 : 16) : 10
  speed +=
    (power * gas * traction -
      (0.15 + Math.abs(speed) * 0.006 + (1 - traction) * 0.85) * speed -
      10 * Math.sin(b.pitch)) *
    dt
  if (brake) speed *= 1 - 4 * dt
  speed = clamp(speed, -15, fast ? 80 : 48)
  const turn = (steer * 0.54) / (1 + 0.0045 * speed ** 2)
  b.yaw += ((speed * Math.tan(turn)) / 2.6) * dt * (brake ? 1.7 : 1)
  b.yaw += b.spin * dt
  b.spin *= Math.exp(-dt * 3.6)
  const lateral = slip * Math.exp(-dt * (ice ? 0.55 : brake ? 1.6 : 11) * traction)
  speed *= MOVE_SCALE
  b.vx = f.x * speed + side.x * lateral
  b.vz = f.z * speed + side.z * lateral
  b.roll = mix(
    b.roll,
    clamp(-slip * 0.04 + steer * speed * 0.005 + (left - right) * 0.05, -0.32, 0.32),
    dt * 6,
  )
}
// Space (the touch jump button) launches and sustains thrust. The neutral
// nozzle angle balances gravity. Pitch changes trade altitude for speed.
export function flyCar(b: Body, pitch: number, steer: number, boost: boolean, dt: number, ice = false) {
  if (!b.hp) return
  b.boosting = boost
  if (b.grounded) {
    drive(b, pitch, steer, false, dt, ice)
    if (!boost) return
    b.grounded = false
    b.vy = 10
    b.pitch = 0.4
  }
  if (b.tires) pitch = steer = 0
  b.yaw += steer * dt * 2.1
  b.roll = mix(b.roll, steer * 0.48, dt * 5)
  const thrust = 52
  const level = Math.asin(19 / thrust)
  b.pitch = mix(b.pitch, (boost ? level : 0) + pitch * 0.78, dt * 5)
  const dir = forward(b.yaw, b.pitch)
  const power = boost ? thrust : 0
  const drag = boost ? 0.7 : 0.24
  b.vx += (dir.x * power - drag * b.vx) * dt
  b.vz += (dir.z * power - drag * b.vz) * dt
  // Ease off lift above the skyline. Gravity and collisions run in integrate.
  b.vy += (Math.min(dir.y * power, thrust * clamp((100 - b.y) / 20, 0, 1)) - b.vy * 1.15) * dt
}

export function wheelHeight(b: Body, s: SceneState) {
  const f = forward(b.yaw),
    r = forward(b.yaw + Math.PI / 2)
  function wheel(u: number, v: number, mask: number) {
    return (
      surface(b.x + f.x * u + r.x * v, b.z + f.z * u + r.z * v, s.earth, b.y) -
      (b.tires & mask && !crushed(b) ? 0.15 : 0)
    )
  }
  const front = (wheel(1.35, -0.8, 1) + wheel(1.35, 0.8, 2)) * 0.5
  const rear = (wheel(-1.35, -0.8, 4) + wheel(-1.35, 0.8, 8)) * 0.5
  return { height: (front + rear) * 0.5, slope: Math.atan2(front - rear, 2.7) }
}
// Keep the whole footprint on the plateau, including airborne cars and thrown bodies.
export function contain(b: Body) {
  const { w, d } = hitbox(b)
  const x = clamp(b.x, bounds.west + w / 2 + 0.18, bounds.east - w / 2 - 0.18)
  const z = clamp(b.z, bounds.north + d / 2 + 0.18, bounds.south - d / 2 - 0.18)
  const clipped = b.x !== x || b.z !== z
  if (clipped && b.kind === 'ball' && !b.holder) {
    // Mirror the remaining travel on each outward axis, including corner hits.
    // Growth can also cross a rail while the ball is already moving away.
    if ((b.x - x) * b.vx > 0) {
      b.vx = -b.vx
      b.x = 2 * x - b.x
    } else b.x = x
    if ((b.z - z) * b.vz > 0) {
      b.vz = -b.vz
      b.z = 2 * z - b.z
    } else b.z = z
    b.yaw = Math.atan2(b.vx, -b.vz)
    return true
  }
  if ((b.x - x) * b.vx > 0) b.vx *= -0.28
  if ((b.z - z) * b.vz > 0) b.vz *= -0.28
  b.x = x
  b.z = z
  return clipped
}

// Sweep the leading edge across each vertical face, before sampling wheel heights.
// The shallow end is open. The downhill side can also be cleared from above.
function rampFaces(
  b: Body,
  earth: Earth,
  prev: { x: number; y: number; z: number },
  impact: (id: number, speed: number) => boolean,
) {
  const { w, d } = hitbox(b)
  const floor = prev.y - b.h / 2
  const stop = (vel: 'vx' | 'vz') => {
    if (isVehicle(b) && Math.abs(b[vel]) > 8) impact(-2, Math.abs(b[vel]))
    if (b.kind === 'bomb') stick(b)
    b[vel] *= isVehicle(b) ? -0.28 : 0
  }
  for (const r of wedges) {
    if (Math.abs(b.x - r.x) * 2 > r.w + w || b.z + d / 2 < r.back || b.z - d / 2 > r.front) continue
    if (buriedRamp(earth, r)) continue
    // The ramp's sides and back end at its base, above the subway.
    if (prev.y + b.h / 2 <= r.base) continue
    if (prev.z < r.back && b.z > prev.z && floor < r.top(r.back) - 0.16) {
      b.z = r.back - d / 2
      stop('vz')
    }
    for (const side of [-1, 1]) {
      const edge = r.x + (side * (r.w + w)) / 2
      if ((prev.x - r.x) * side < r.w / 2 || (b.x - prev.x) * side >= 0) continue
      const t = clamp((edge - prev.x) / (b.x - prev.x), 0, 1)
      const z = mix(prev.z, b.z, t)
      if (z + d / 2 <= r.back || z - d / 2 >= r.front || floor >= r.top(z) - 0.18) continue
      b.x = edge
      stop('vx')
    }
  }
}
// A column can have multiple floors. Sample at the previous center height
// for the whole substep, so jumping into a ceiling cannot select the street.
export function tunnelContact(
  b: Body,
  s: SceneState,
  previous: { x: number; y: number; z: number },
  was: boolean,
) {
  const earth = s.earth
  const feet = previous.y - b.h / 2
  const coasting = b.kind === 'ball' || b.kind === 'train'
  if (
    !earth.columns.size ||
    (!coasting && feet > 0) ||
    (previous.y < tunnel.ceiling && inTunnel(previous.x, previous.z))
  )
    return
  if (!earth.passage(previous.x, previous.z, previous.y) && !earth.passage(b.x, b.z, previous.y)) return
  const bomb = b.kind === 'bomb'
  const car = isVehicle(b)
  const shape = hitbox(b)
  const dx = shape.w / 2 - 0.001,
    dz = shape.d / 2 - 0.001
  function space(x: number, z: number) {
    // Follow the actual triangle under the centre instead of snapping to
    // the highest two-metre cell. Still reject walls across the footprint.
    let floor = surface(x, z, earth, previous.y)
    let ceiling = earth.passage(x, z, previous.y)?.ceiling ?? Infinity
    let edge = floor
    function probe(u: number, v: number, clearance = 0) {
      edge = Math.max(edge, surface(u, v, earth, previous.y) - clearance)
      const gap = earth.passage(u, v, previous.y)
      if (gap) ceiling = Math.min(ceiling, gap.ceiling + clearance)
    }
    // A sphere can rest on the lip of a small hole. At 80% of the
    // radius its underside is 40% of the radius above the lowest point.
    if (b.kind === 'ball') {
      const r = b.w / 2
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4
        probe(x + Math.cos(angle) * r * 0.8, z + Math.sin(angle) * r * 0.8, r * 0.4)
      }
      floor = edge
    } else if (b.kind === 'train') {
      // Sample the axles in the carriage frame, including on bends.
      const f = forward(b.yaw)
      for (const along of [-TRAIN_AXLE, TRAIN_AXLE])
        for (const side of [-b.w / 2, b.w / 2])
          probe(x + f.x * along - f.z * side, z + f.z * along + f.x * side)
      floor = edge
    } else if (!bomb) {
      for (const u of [x - dx, x + dx]) for (const v of [z - dz, z + dz]) probe(u, v)
    }
    if (previous.y < bridgeBottom && intactBridge(x, z, earth)) ceiling = Math.min(ceiling, bridgeBottom)
    // Unpowered bodies can only climb as far as their momentum carries them.
    const step = bomb ? 0 : was ? 1.05 : 0.15
    const blocked =
      floor > feet + step ||
      (coasting && floor - feet > (b.vx ** 2 + b.vz ** 2) / (2 * GRAVITY) + 1e-6) ||
      edge > Math.max(floor, feet) + 1.05 ||
      ceiling < Math.max(floor, feet) + b.h - 0.001
    return { floor, ceiling, blocked }
  }
  // Resolve axes independently to allow sliding along a wall. Closing the
  // gap horizontally must also leave room for the head after a step up.
  if (b.x !== previous.x && space(b.x, previous.z).blocked) {
    b.x = previous.x
    b.vx *= car ? -0.28 : 0
    if (bomb) stick(b)
  }
  if (b.z !== previous.z && space(b.x, b.z).blocked) {
    b.z = previous.z
    b.vz *= car ? -0.28 : 0
    if (bomb) stick(b)
  }
  const contact = space(b.x, b.z)
  if (coasting && contact.floor > feet) {
    const speed2 = b.vx ** 2 + b.vz ** 2
    if (speed2) {
      const scale = Math.sqrt(Math.max(0, 1 - (2 * GRAVITY * (contact.floor - feet)) / speed2))
      b.vx *= scale
      b.vz *= scale
    }
  }
  return contact
}

const strides: Partial<Record<Body['kind'], number>> = {
  car: 1.6,
  tank: 1.6,
  bomb: 0.16,
  player: 0.42 * MOVE_SCALE,
}
export function integrate(
  b: Body,
  s: SceneState,
  dt: number,
  onImpact: (id: number, speed: number) => boolean,
  contacts?: readonly Body[],
) {
  if (b.kind === 'bomb' && followBomb(b, s)) return false
  // Fast debris and thrown people must not skip a thin panel within one tick.
  const travel = Math.max(velocity(b), Math.abs(b.vy)) * dt
  const maxTravel = strides[b.kind] ?? 0.42
  const count = clamp(Math.ceil(travel / maxTravel), 1, 12)
  for (let i = 0; i < count; i++) {
    if (integrateSlice(b, s, dt / count, onImpact, contacts)) return true
    if (b.kind === 'player' && touchesLava(b)) break
    if (b.netUntil === 0 && b.grounded) break
    if (b.kind === 'bomb' && followBomb(b, s)) break
  }
  return false
}
function integrateSlice(
  b: Body,
  s: SceneState,
  dt: number,
  onImpact: (id: number, speed: number) => boolean,
  contacts?: readonly Body[],
) {
  const car = isVehicle(b),
    projectile = b.kind === 'bomb'
  const previous = { x: b.x, y: b.y, z: b.z },
    base = b.y - b.h * 0.5
  const was = b.grounded
  b.grounded = false
  b.x += b.vx * dt
  b.z += b.vz * dt
  contain(b)
  if (projectile && (b.vx * (b.x - previous.x) < 0 || b.vz * (b.z - previous.z) < 0)) {
    stick(b)
    return false
  }
  rampFaces(b, s.earth, previous, onImpact)
  if (projectile && followBomb(b, s)) return false
  const space = tunnelContact(b, s, previous, was)
  if (projectile && followBomb(b, s)) return false
  b.vy -= GRAVITY * dt
  b.y += b.vy * dt
  if (space && b.y + b.h / 2 > space.ceiling) {
    b.y = space.ceiling - b.h / 2
    b.vy = Math.min(0, b.vy)
    if (projectile) {
      stick(b)
      return false
    }
  }
  const wheels = car ? wheelHeight(b, s) : undefined
  let floor = wheels?.height ?? space?.floor ?? surface(b.x, b.z, s.earth, b.y)
  if (floor > base + 1.1 && was && !(car && velocity(b) * dt > 1)) {
    b.x = previous.x
    b.z = previous.z
    b.vx *= -0.1
    b.vz *= -0.1
    floor = base
  }
  if (b.kind === 'npc') {
    const water = wadingFloor(b.x, b.z, s.earth, floor, b.h)
    floor = Math.min(water, (space?.ceiling ?? Infinity) - b.h)
  }
  if (projectile) {
    const r = b.w / 2
    if (s.rising) for (const box of s.rising.values()) if (stickFace(b, box)) return false
    for (const p of nearby(b.x, b.z, r, b.y, b.h / 2)) {
      if (s.removed.has(p.id)) continue
      if (p.kind === 'stairs') {
        for (const tread of stairSteps(p)) if (stickFace(b, tread, { part: p.id })) return false
      } else if (stickFace(b, p, { part: p.id })) return false
    }
    for (const hit of s.earth.transit.targets(b.x, b.z, r))
      if (stickFace(b, hit, { transit: hit.id })) return false
    for (const wall of nearScenery(b.x, b.z, r, s.earth)) if (stickFace(b, wall)) return false
    const owner = s.bodies.get(b.owner)
    for (const host of s.bodies.values()) {
      if (
        host.id === b.owner ||
        host.id === owner?.ride ||
        host.ride ||
        host.kind === 'bomb' ||
        host.kind === 'rocket' ||
        ballHolding(s, host) ||
        Math.abs(host.x - b.x) > 8 ||
        Math.abs(host.z - b.z) > 8
      )
        continue
      if (host.kind === 'pad' && b.vy <= 0 && base >= host.y && overlap(b, host)) {
        b.vy = 22
        b.y = host.y + host.h / 2 + b.h / 2
        return true
      }
      if (stickFace(b, host, undefined, host)) return false
    }
    if (b.y - b.h / 2 <= floor + 0.012) {
      b.y = floor + b.h / 2
      stick(b, { ground: true })
    }
    return false
  }
  const shape = hitbox(b)
  function collide(p: Box, id: number) {
    shape.x = b.x
    shape.y = b.y
    shape.z = b.z
    if (!overlap(shape, p)) return
    const top = p.y + p.h / 2
    if (base >= top - 0.34 && b.vy <= 1) {
      floor = Math.max(floor, top)
      return
    }
    if (previous.y + b.h / 2 <= p.y - p.h / 2 + 0.08 && b.vy > 0) {
      b.vy = 0
      b.y = p.y - p.h / 2 - b.h / 2
      return
    }
    if (b.netUntil || (id >= 0 && onImpact(id, velocity(b)))) return
    const dx = (shape.w + p.w) * 0.5 - Math.abs(b.x - p.x),
      dz = (shape.d + p.d) * 0.5 - Math.abs(b.z - p.z)
    const axis = dx < dz ? 'x' : 'z',
      v = axis === 'x' ? 'vx' : 'vz'
    const sign = b[axis] >= p[axis] ? 1 : -1
    b[axis] += sign * Math.min(dx, dz)
    if (b[v] * sign < 0) b[v] *= car ? -0.32 : 0
  }
  const reach = Math.max(shape.w, shape.d) / 2 + 0.2
  for (const wall of nearScenery(b.x, b.z, reach, s.earth)) collide(wall, -1)
  if (s.rising) for (const box of s.rising.values()) collide(box, -1)
  if (s.covers) for (const id of s.covers) collide(roofHatches[id], -1)
  let stepDown =
    was &&
    !car &&
    Math.abs(floor - base) < 0.34 &&
    (onStairs(previous.x, previous.z) || onTrack(previous.x, previous.z))
  for (const p of nearby(b.x, b.z, reach, b.y, b.h / 2 + 0.32)) {
    if (s.removed.has(p.id)) continue
    if (p.kind === 'stairs') {
      for (const tread of stairSteps(p)) {
        const top = tread.y + tread.h / 2
        if (
          was &&
          !car &&
          b.vy <= 0 &&
          Math.abs(top - base) < 0.28 &&
          Math.abs(tread.x - b.x) < (tread.w + b.w) / 2 &&
          Math.abs(tread.z - b.z) < (tread.d + b.d) / 2
        ) {
          stepDown = true
          floor = Math.max(floor, top)
        } else collide(tread, p.id)
      }
    } else collide(p, p.id)
  }
  if (stepDown && floor < base && b.vy <= 0) b.y = floor + b.h / 2
  for (const p of contacts ?? s.bodies.values()) {
    if (p === b || p.holder || Math.abs(p.x - b.x) > 7) continue
    if (p.kind === 'block' || (p.kind === 'robot' && !car)) collide(p, -1)
    else if (
      (b.kind === 'player' || b.kind === 'npc' || b.kind === 'boss') &&
      (p.kind === 'player' || p.kind === 'npc' || p.kind === 'boss') &&
      p.hp > 0 &&
      b.hp > 0 &&
      !p.ride &&
      !p.grind
    ) {
      // Slide on the contact plane. A walker reverses course if its route is blocked.
      collide(p, -1)
    } else if (
      p.kind === 'pad' &&
      Math.abs(p.z - b.z) < (shape.d + p.d) / 2 &&
      Math.abs(p.x - b.x) < (shape.w + p.w) / 2 &&
      base > p.y - 1 &&
      base < p.y + 0.55 &&
      b.vy <= 0 &&
      b.kind !== 'pad' &&
      !(b.kind === 'player' && restrained(s, b))
    ) {
      b.vy = car ? 18 : 22
      b.y = p.y + p.h / 2 + b.h / 2
      return true
    }
  }
  let landingVy = 0
  if (wheels) {
    // A roof or block under the wheels overrides the terrain below. Using
    // airborne pitch on a level platform makes even a parked car accelerate.
    const slope = floor > wheels.height ? 0 : wheels.slope
    if (!was) {
      const dir = forward(b.yaw)
      landingVy = Math.min(0, (b.vx * dir.x + b.vz * dir.z) * Math.tan(slope))
    }
    if (!isRocketCar(b) || was || !b.hp) {
      if (Math.abs(floor - base) < 0.55) b.pitch = mix(b.pitch, clamp(slope, -0.8, 0.8), dt * 12)
      else b.pitch = mix(b.pitch, clamp(Math.atan2(b.vy, velocity(b)), -0.75, 0.75), dt * 2)
    }
  }
  if (b.y - b.h * 0.5 <= floor + 0.012) {
    b.y = floor + b.h * 0.5
    // Keep downhill velocity, too. Zeroing it every tick makes the wheels
    // lose contact and steering on even a gentle descent.
    b.grounded = true
    b.vy = car && was ? clamp((floor - base) / dt, -22, 22) : landingVy
    if (!car || b.hp <= 0) {
      // A heavy carriage coasts beyond its leading axle after losing the rails.
      let damp = b.stun ? 0.89 : 0.78
      if (b.kind === 'train') damp = 0.985
      if (b.kind === 'player' && powerOn(s, b.id, 'winter')) damp = 0.989
      b.vx *= damp ** (dt * 30)
      b.vz *= damp ** (dt * 30)
    }
  }
  return false
}
