import { earthLift, type Earth } from './earth.ts'
import { clamp, type Box } from './math.ts'

export const ERUPTION_MS = 60_000
export const RUMBLE_MS = 1000
export const GROW_MS = 5000
export const PEAK = 52
export const RIM = 7
export const BASE = 44
export const STREAMS = 7
export const BALL_RADIUS = 1.25

// Launch parameters are enough to replay a ball between snapshots and on a late join.
export type LavaBall = { start: number; vx: number; vy: number; vz: number }
export type Volcano = {
  x: number
  z: number
  start: number
  resetAt: number
  owner: number
  target: number
  cleared: boolean
  brokenRamps: number[]
  nextShot: number
  balls: LavaBall[]
}

export function volcanoScale(v: Volcano, now: number) {
  const t = clamp((now - v.start - RUMBLE_MS) / GROW_MS, 0, 1)
  return t * t * (3 - 2 * t) * (1 - earthLift(now, v.resetAt))
}

export function volcanoShake(v: Volcano, player: number, now: number) {
  if (v.target !== player || now < v.start || now >= v.start + RUMBLE_MS + GROW_MS) return 0
  return 0.32 * (1 - volcanoScale(v, now) ** 2)
}

// A shallow caldera surrounded by steep rock that flattens out at the foot.
export function profile(r: number) {
  if (r <= RIM) return PEAK - 2 * (1 - (r / RIM) ** 2)
  const t = clamp((BASE - r) / (BASE - RIM), 0, 1)
  return PEAK * t * (0.54 + 0.46 * t)
}

export function footprint(v: Volcano, box: Pick<Box, 'x' | 'z' | 'w' | 'd'>) {
  const dx = Math.max(0, Math.abs(box.x - v.x) - box.w / 2)
  const dz = Math.max(0, Math.abs(box.z - v.z) - box.d / 2)
  return dx * dx + dz * dz < BASE * BASE
}

export function mountainFloor(earth: Earth, x: number, z: number) {
  let height = -Infinity
  for (const v of earth.volcanoes) {
    const dx = x - v.x,
      dz = z - v.z
    if (dx * dx + dz * dz >= BASE * BASE) continue
    const scale = volcanoScale(v, earth.now)
    if (scale > 0) height = Math.max(height, profile(Math.hypot(dx, dz)) * scale)
  }
  return height
}

// Use the same winding channels and advancing fronts for drawing and contact.
export function streamAngle(i: number, r: number) {
  return (i * Math.PI * 2) / STREAMS + 0.082 * Math.sin(r * 0.23 + i * 4) + 0.04 * Math.cos(0.49 * r + i)
}

export function streamWidth(i: number, r: number) {
  return 1.45 + 0.33 * Math.sin(r * 0.57 + i) + 0.7 * clamp((r - BASE) / 8, 0, 1)
}

export function streamReach(v: Volcano, i: number, now: number) {
  const elapsed = now - v.start - RUMBLE_MS - GROW_MS
  if (elapsed < 0 || now >= v.start + ERUPTION_MS) return 0
  return Math.min(BASE + 10 + ((i * 5) % 9), RIM + elapsed * (0.009 + (i % 3) * 0.0015))
}

export function inFlow(v: Volcano, x: number, z: number, now: number) {
  const r = Math.hypot(x - v.x, z - v.z)
  const angle = Math.atan2(z - v.z, x - v.x)
  const i = (Math.round((angle * STREAMS) / (2 * Math.PI)) + STREAMS) % STREAMS
  const reach = streamReach(v, i, now)
  return (
    reach > 0 &&
    r <= reach &&
    (r <= RIM || Math.abs(Math.sin(angle - streamAngle(i, r))) * r <= streamWidth(i, r))
  )
}

export function ballPosition(v: Volcano, ball: LavaBall, now: number) {
  const t = (now - ball.start) / 1000
  return {
    x: v.x + ball.vx * t,
    y: PEAK + BALL_RADIUS + ball.vy * t - 9.5 * t * t,
    z: v.z + ball.vz * t,
  }
}
