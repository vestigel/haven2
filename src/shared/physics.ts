import { clamp, mix, forward, overlap, type Box } from './math.ts'
import { bounds, nearby, surface, inTunnel, wedges, stairSteps } from './map.ts'
import { hitbox, type Body, type SceneState } from './state.ts'

export function velocity(b: Body) {
  return Math.hypot(b.vx, b.vz)
}
export function impulse(b: Body, yaw: number, speed: number, up: number) {
  b.vx += Math.sin(yaw) * speed
  b.vz -= Math.cos(yaw) * speed
  b.vy = up
  b.grounded = false
}
// Resolve velocity into a rotating wheel frame. Grip, rolling drag and steering
// act only through the contact patch. A flat on one side induces steering pull.
export function drive(b: Body, gas: number, steer: number, brake: boolean, dt: number) {
  if (!b.grounded || b.hp <= 0) return
  const f = forward(b.yaw),
    side = forward(b.yaw + Math.PI / 2)
  const flats = [1, 2, 4, 8].map((mask) => Number(!!(b.tires & mask)))
  const left = flats[0] + flats[2],
    right = flats[1] + flats[3],
    traction = 1 - (left + right) * 0.18
  let speed = b.vx * f.x + b.vz * f.z
  const slip = b.vx * side.x + b.vz * side.z
  const power = speed * gas < 0 ? 27 : gas > 0 ? 16 : 10
  speed +=
    (power * gas * traction -
      (0.15 + Math.abs(speed) * 0.006 + (1 - traction) * 0.85) * speed -
      10 * Math.sin(b.pitch)) *
    dt
  if (brake) speed *= 1 - 4 * dt
  speed = clamp(speed, -15, 48)
  const turn = (steer * 0.54 + (right - left) * 0.032) / (1 + 0.0045 * speed ** 2)
  b.yaw += ((speed * Math.tan(turn)) / 2.6) * dt * (brake ? 1.7 : 1)
  b.yaw += b.spin * dt
  b.spin *= Math.exp(-dt * 3.6)
  const lateral = slip * Math.exp(-dt * (brake ? 1.6 : 11) * traction)
  b.vx = f.x * speed + side.x * lateral
  b.vz = f.z * speed + side.z * lateral
  b.roll = mix(
    b.roll,
    clamp(-slip * 0.04 + steer * speed * 0.005 + (left - right) * 0.05, -0.32, 0.32),
    dt * 6,
  )
}
export function wheelHeight(b: Body, s: SceneState) {
  const f = forward(b.yaw),
    r = forward(b.yaw + Math.PI / 2)
  function wheel(u: number, v: number, mask: number) {
    return (
      surface(b.x + f.x * u + r.x * v, b.z + f.z * u + r.z * v, s.craters, b.y) - (b.tires & mask ? 0.15 : 0)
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
  if ((b.x - x) * b.vx > 0) b.vx *= -0.28
  if ((b.z - z) * b.vz > 0) b.vz *= -0.28
  b.x = x
  b.z = z
}

// Sweep the leading edge across each vertical face, before sampling wheel heights.
// The shallow end is open. The downhill side can also be cleared from above.
function rampFaces(
  b: Body,
  prev: { x: number; y: number; z: number },
  impact: (id: number, speed: number) => boolean,
) {
  const { w, d } = hitbox(b)
  const floor = prev.y - b.h / 2
  const stop = (vel: 'vx' | 'vz') => {
    if (b.kind === 'car' && Math.abs(b[vel]) > 8) impact(-2, Math.abs(b[vel]))
    b[vel] *= b.kind === 'car' ? -0.28 : b.kind === 'bomb' ? -0.45 : 0
  }
  for (const r of wedges) {
    if (Math.abs(b.x - r.x) * 2 > r.w + w || b.z + d / 2 < r.back || b.z - d / 2 > r.front) continue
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
export function integrate(
  b: Body,
  s: SceneState,
  dt: number,
  onImpact: (id: number, speed: number) => boolean,
) {
  // Fast debris and thrown people must not skip a thin panel within one tick.
  const count = Math.min(
    12,
    Math.max(1, Math.ceil((Math.max(velocity(b), Math.abs(b.vy)) * dt) / (b.kind === 'car' ? 1.6 : 0.42))),
  )
  for (let i = 0; i < count; i++) if (integrateSlice(b, s, dt / count, onImpact)) return true
  return false
}
function integrateSlice(
  b: Body,
  s: SceneState,
  dt: number,
  onImpact: (id: number, speed: number) => boolean,
) {
  const car = b.kind === 'car',
    projectile = b.kind === 'bomb'
  const previous = { x: b.x, y: b.y, z: b.z },
    base = b.y - b.h * 0.5
  const was = b.grounded
  b.grounded = false
  b.x += b.vx * dt
  b.z += b.vz * dt
  contain(b)
  rampFaces(b, previous, onImpact)
  b.vy -= 19 * dt
  b.y += b.vy * dt
  let landingVy = 0
  let floor = surface(b.x, b.z, s.craters, b.y)
  if (car) {
    const wheels = wheelHeight(b, s)
    floor = wheels.height
    if (!was) {
      const dir = forward(b.yaw)
      landingVy = Math.min(0, (b.vx * dir.x + b.vz * dir.z) * Math.tan(wheels.slope))
    }
    if (Math.abs(floor - base) < 0.55) b.pitch = mix(b.pitch, clamp(wheels.slope, -0.8, 0.8), dt * 12)
    else b.pitch = mix(b.pitch, clamp(Math.atan2(b.vy, velocity(b)), -0.75, 0.75), dt * 2)
  }
  if (b.y < 9 && inTunnel(b.x, b.z)) {
    if (b.y > 7 - b.h / 2) {
      b.y = 7 - b.h / 2
      b.vy = Math.min(0, b.vy)
    }
    if (Math.abs(b.x + 212) > 4.85 - b.w * 0.5) {
      b.x = clamp(b.x, -216.85 + b.w * 0.5, -207.15 - b.w * 0.5)
      b.vx = 0
    }
  }
  if (floor > base + 1.1 && was && !(car && velocity(b) * dt > 1)) {
    b.x = previous.x
    b.z = previous.z
    b.vx *= -0.1
    b.vz *= -0.1
    floor = base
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
    if (id >= 0 && onImpact(id, velocity(b))) return
    const dx = (shape.w + p.w) * 0.5 - Math.abs(b.x - p.x),
      dz = (shape.d + p.d) * 0.5 - Math.abs(b.z - p.z)
    const axis = dx < dz ? 'x' : 'z',
      v = axis === 'x' ? 'vx' : 'vz'
    const sign = b[axis] >= p[axis] ? 1 : -1
    b[axis] += sign * Math.min(dx, dz)
    if (b[v] * sign < 0) b[v] *= car ? -0.32 : projectile ? -0.55 : 0
  }
  let stepDown = false
  for (const p of nearby(b.x, b.z, Math.max(shape.w, shape.d) / 2 + 0.2, b.y, b.h / 2 + 0.32)) {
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
  for (const p of s.bodies.values()) {
    if (p === b || p.holder || Math.abs(p.x - b.x) > 7) continue
    if (p.kind === 'block') collide(p, -1)
    else if (
      (b.kind === 'player' || b.kind === 'npc') &&
      (p.kind === 'player' || p.kind === 'npc') &&
      p.hp > 0 &&
      b.hp > 0 &&
      !p.ride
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
      b.kind !== 'pad'
    ) {
      b.vy = car ? 18 : 22
      b.y = p.y + p.h / 2 + b.h / 2
      return true
    }
  }
  if (b.y - b.h * 0.5 <= floor + 0.012) {
    b.y = floor + b.h * 0.5
    if (projectile && b.vy < -2) b.vy *= -0.46
    // Keep downhill velocity, too. Zeroing it every tick makes the wheels
    // lose contact and steering on even a gentle descent.
    else {
      b.grounded = true
      b.vy = car && was ? clamp((floor - base) / dt, -22, 22) : landingVy
    }
    if (!car || b.hp <= 0) {
      const damp = projectile ? 0.95 : b.stun ? 0.89 : 0.78
      b.vx *= damp ** (dt * 30)
      b.vz *= damp ** (dt * 30)
    }
  }
  return false
}
