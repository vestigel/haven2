import { cloudPart, cloudSides, cloudTop, skyClouds } from './sky.ts'
import { bounds, buildingParts, buildings, parts, storey, surface } from './map.ts'
import { add, clamp, dist, forward, rayBox, type Point } from './math.ts'
import { GRAVITY } from './physics.ts'
import { camera, powerOn, type Body, type Hook, type Input, type SceneState } from './state.ts'
import { trace } from './weapons.ts'

const edgeRange = 60
const zipRange = 80
const reelSpeed = 29
const zipSpeed = 42
const zipDrag = 0.35
const blocks = buildings.map((b) => {
  const h = b.floors * storey + 0.34
  return { ...b, h, y: b.base + h / 2 }
})
const aimCone = Math.cos((10 * Math.PI) / 180)
type Edge = { point: Point; direction: Point; span: number; part: number }
function edge(point: Point, end: Point, part: number): Edge {
  const span = dist(point, end)
  const direction = add(end, point, -1)
  direction.x /= span
  direction.y /= span
  direction.z /= span
  return { point, direction, span, part }
}

const cloudEdges = skyClouds.map(({ x, y, z, r, h }) => {
  const result: Edge[] = []
  for (const sign of [-1, 1]) {
    const radius = sign < 0 ? r : r * cloudTop
    const vertex = (i: number) => {
      const angle = (2 * Math.PI * i) / cloudSides
      return { x: x + Math.sin(angle) * radius, y: y + sign * h / 2, z: z + Math.cos(angle) * radius }
    }
    for (let i = 0; i < cloudSides; i++) result.push(edge(vertex(i), vertex(i + 1), cloudPart))
  }
  return result
})

// Only exterior roof rims and vertical corners. Keep each segment tied to
// its actual tile so a missing panel leaves a gap in the aim assist.
const edges = buildings.map((b, id) => {
  const result: Edge[] = []
  function segment(part: number, axis: keyof Point, x: number, y: number, z: number, end: number) {
    result.push(edge({ x, y, z }, { x, y, z, [axis]: end }, part))
  }
  for (const tile of buildingParts[id]) {
    if (tile.kind !== 'roof' && tile.kind !== 'wall') continue
    const { x, y, z, w, h, d } = tile
    const top = y + h / 2
    // A low corner would drag the player straight into the street.
    if (top <= b.base + 6) continue
    for (const sign of [-1, 1]) {
      const sideX = x + (sign * w) / 2
      const sideZ = z + (sign * d) / 2
      const rimX = sideX === b.x + (sign * b.w) / 2
      const rimZ = sideZ === b.z + (sign * b.d) / 2
      if (tile.kind === 'roof') {
        if (rimX) segment(tile.id, 'z', sideX, top, z - d / 2, z + d / 2)
        if (rimZ) segment(tile.id, 'x', x - w / 2, top, sideZ, x + w / 2)
      } else {
        // Either of the two perpendicular walls can support the corner.
        const bottom = Math.max(b.base + 6, y - h / 2)
        if (w > d && rimX) segment(tile.id, 'y', sideX, bottom, b.z + (Math.sign(z - b.z) * b.d) / 2, top)
        if (d > w && rimZ) segment(tile.id, 'y', b.x + (Math.sign(x - b.x) * b.w) / 2, bottom, sideZ, top)
      }
    }
  }
  return result
})

export function grappleTarget(s: SceneState, p: Body, yaw: number, pitch: number): Hook | undefined {
  if (!p.hp || p.ladder || p.ride || p.grind || p.held) return
  const { eye, front } = camera(s, p, yaw, pitch)
  const candidates: { anchor: Point; part: number; score: number; length: number }[] = []
  const obstacles: number[] = []
  function consider({ point, direction, span, part }: Edge) {
    // Maximize cosine to the aim ray along the segment, including diagonal rims.
    const dx = point.x - eye.x,
      dy = point.y - eye.y,
      dz = point.z - eye.z
    const a = dx * direction.x + dy * direction.y + dz * direction.z
    const u = front.x * direction.x + front.y * direction.y + front.z * direction.z
    const dot = dx * front.x + dy * front.y + dz * front.z - a * u
    const r2 = dx * dx + dy * dy + dz * dz - a * a
    const t = clamp(dot > 0 ? (u * r2) / dot : u > 0 ? Infinity : -Infinity, a, a + span)
    const score = (dot + t * u) / Math.sqrt(r2 + t * t)
    if (!(score >= aimCone)) return
    const anchor = add(point, direction, t - a)
    if (
      part === cloudPart &&
      (anchor.x < bounds.west || anchor.x > bounds.east || anchor.z < bounds.north || anchor.z > bounds.south)
    )
      return
    const length = dist(p, anchor)
    if (length >= 4 && length <= edgeRange) candidates.push({ anchor, part, score, length })
  }
  for (const [id, building] of buildings.entries()) {
    if (
      Math.abs(p.x - building.x) > edgeRange + building.w / 2 ||
      Math.abs(p.z - building.z) > edgeRange + building.d / 2
    )
      continue
    obstacles.push(id)
    for (const segment of edges[id]) if (!s.removed.has(segment.part)) consider(segment)
  }
  if (!powerOn(s, p.id, 'night')) {
    for (const [id, cloud] of skyClouds.entries()) {
      if (
        Math.abs(p.y - cloud.y) > edgeRange + cloud.h / 2 ||
        dist(p, cloud) > edgeRange + cloud.r + cloud.h / 2
      )
        continue
      for (const segment of cloudEdges[id]) consider(segment)
    }
  }
  function clear(from: Point, to: Point) {
    const d = dist(from, to)
    const ray = { x: (to.x - from.x) / d, y: (to.y - from.y) / d, z: (to.z - from.z) / d }
    // Many edges can line up behind a single facade. Reject those with a
    // cheap box check before tracing scenery, vehicles and individual tiles.
    for (const id of obstacles) {
      if (rayBox(from, ray, blocks[id], d - 0.04) === Infinity) continue
      if (
        buildingParts[id].some(
          (tile) =>
            tile.kind === 'wall' && !s.removed.has(tile.id) && rayBox(from, ray, tile, d - 0.04) < Infinity,
        )
      )
        return false
    }
    return dist(trace(s, p, from, ray, d).point, to) < 0.04
  }
  // A third-person camera can peek past a wall that still blocks the gun.
  candidates.sort((a, b) => b.score - a.score || a.length - b.length)
  for (const { anchor, part, length } of candidates)
    if (clear(eye, anchor) && clear(p, anchor)) return { kind: 'edge', ...anchor, part, length }

  // Keep the free end on the crosshair ray, short of the first obstruction
  // or the island boundary. Leave room for the player's feet on a descent.
  let limit = zipRange
  if (front.x > 0) limit = Math.min(limit, (bounds.east - eye.x) / front.x)
  if (front.x < 0) limit = Math.min(limit, (bounds.west - eye.x) / front.x)
  if (front.z > 0) limit = Math.min(limit, (bounds.south - eye.z) / front.z)
  if (front.z < 0) limit = Math.min(limit, (bounds.north - eye.z) / front.z)
  const hit = trace(s, p, eye, front, limit).point
  let anchor = add(hit, front, -1.6)
  const floor = surface(anchor.x, anchor.z, s.earth, anchor.y) + p.h / 2 + 0.6
  if (front.y < 0 && anchor.y < floor) anchor = add(eye, front, (floor - eye.y) / front.y)
  // A nearby wall can intersect the camera ray behind the player's shoulder.
  const ahead = (anchor.x - p.x) * front.x + (anchor.y - p.y) * front.y + (anchor.z - p.z) * front.z
  if (ahead >= 4) return { kind: 'zipline', ...anchor, length: dist(p, anchor) }
}

export function attach(p: Body, hook: Hook, i: Input) {
  p.hook = hook
  p.ziplineCoast = false
  if (hook.kind === 'zipline') {
    p.vx = p.vy = p.vz = 0
    p.grappleFlight = true
    return
  }
  // Start a standing swing along the facade, so even a head-on shot has
  // tangential speed. Prefer existing motion and the player's steering.
  if (!p.grappleFlight) {
    const b = hook.part === cloudPart ? { ...hook, w: 0, d: 0 } : buildings[parts[hook.part].building]
    const dx = Math.abs(p.x - b.x) - b.w / 2
    const dz = Math.abs(p.z - b.z) - b.d / 2
    const alongZ = dx > 0 && (dz <= 0 || dx < dz)
    const dir = forward(i.yaw)
    const steer = alongZ ? dir.z * i.move + dir.x * i.strafe : dir.x * i.move - dir.z * i.strafe
    const v = alongZ ? 'vz' : 'vx'
    const offset = alongZ ? hook.z - p.z : hook.x - p.x
    const sign = Math.sign(Math.abs(steer) > 0.1 ? steer : Math.abs(p[v]) > 2 ? p[v] : offset) || 1
    if (Math.abs(p[v]) < 17) p[v] = sign * 17
  }
  // Give a long cast just enough lift to stay above the street until
  // the reel catches up. Keep the existing vertical speed on short chains.
  const time = hook.length / reelSpeed
  const lift = (GRAVITY * time) / 2 + (3 - p.y) / time
  p.vy = Math.max(p.vy, p.grounded ? 8 : -Infinity, lift)
  p.grounded = false
  p.grappleFlight = true
}

export function releaseGrapple(p: Body) {
  if (p.hook?.kind === 'zipline') {
    p.ziplineCoast = true
    p.vy = Math.min(0, p.vy)
  }
  p.hook = undefined
}

export function moveGrapple(p: Body, i: Input, dt: number) {
  const h = p.hook
  if (h?.kind === 'zipline') {
    // Pull toward the fixed shot even if the player turns.
    // The normal movement solver still sweeps the body against solid scenery.
    h.length = dist(p, h)
    const rate = Math.min(zipSpeed / h.length, 1 / dt)
    p.vx = (h.x - p.x) * rate
    p.vy = (h.y - p.y) * rate + GRAVITY * dt
    p.vz = (h.z - p.z) * rate
    return
  }
  if (p.ziplineCoast) {
    const drag = Math.exp(-zipDrag * dt)
    p.vx *= drag
    p.vz *= drag
  }
  const dir = forward(i.yaw)
  const accel = ((p.hook ? 16 : 9) * dt) / Math.max(1, Math.hypot(i.move, i.strafe))
  p.vx += (dir.x * i.move - dir.z * i.strafe) * accel
  p.vz += (dir.z * i.move + dir.x * i.strafe) * accel
  if (!h) return

  // Reel in enough to clear the street, then swing on a fixed radius.
  const radius = Math.min(14, h.y - 3)
  // A collision may have stopped the player short of the predicted step.
  // Let the winch stall instead of accumulating an unbounded impulse.
  const separation = dist(h, p)
  h.length = Math.max(separation, Math.min(h.length, radius))
  h.length -= clamp((h.length - radius) * 2, 0, reelSpeed) * dt
  // Constrain the predicted step before collision resolution. Only outward
  // motion stretches the cable. Gravity and steering act along the tangent.
  const x = p.x + p.vx * dt - h.x
  const y = p.y + (p.vy - GRAVITY * dt) * dt - h.y
  const z = p.z + p.vz * dt - h.z
  const distance = Math.hypot(x, y, z)
  if (distance > h.length) {
    const tension = (distance - h.length) / (distance * dt)
    p.vx -= x * tension
    p.vy -= y * tension
    p.vz -= z * tension
  }
  const b = h.part === cloudPart ? undefined : blocks[parts[h.part].building]
  // Redirect a head-on approach up the face rather than lose the normal
  // speed on impact. Leave ordinary corner passes and roof landings alone.
  if (b && p.y - p.h / 2 < b.h) {
    const deflect = (axis: 'x' | 'z', width: number, velocity: 'vx' | 'vz') => {
      const sign = Math.sign(p[axis] - b[axis])
      const gap = Math.abs(p[axis] - b[axis]) - width / 2
      const approach = -p[velocity] * sign
      if (approach > 2 && gap >= 0 && gap < 0.65 + approach * dt) {
        p[velocity] = 0.15 * sign * approach
        p.vy = Math.sqrt(Math.max(0, p.vy) ** 2 + approach ** 2)
      }
    }
    if (Math.abs(p.z - b.z) < b.d / 2 + 0.45) deflect('x', b.w, 'vx')
    if (Math.abs(p.x - b.x) < b.w / 2 + 0.45) deflect('z', b.d, 'vz')
  }
  const speed = Math.hypot(p.vx, p.vy, p.vz)
  if (speed > 42) {
    p.vx *= 42 / speed
    p.vy *= 42 / speed
    p.vz *= 42 / speed
  }
}

export function finishGrappleStep(p: Body, now: number, wasGrounded: boolean, bounced: boolean, dt: number) {
  const h = p.hook
  if (h?.kind === 'zipline') {
    const remaining = dist(p, h)
    // Slide off the launch roof before counting ground contact as a landing.
    // Release at the endpoint or if a collision stops the pull.
    if (bounced) p.hook = undefined
    else if (remaining < 0.05 && !p.grounded) {
      // The last pull may cover only a fraction of a tick. Undo its speed
      // limit without restoring any velocity lost to a collision.
      const scale = h.length > 0 ? Math.max(1, (zipSpeed * dt) / h.length) : 1
      p.vx *= scale
      p.vz *= scale
      p.vy *= scale
      releaseGrapple(p)
    } else if (remaining < 0.05 || remaining >= h.length - 0.01 || (p.grounded && !wasGrounded)) {
      p.hook = undefined
      p.vx = p.vy = p.vz = 0
    } else {
      h.length = remaining
      return
    }
  }
  if (p.grounded) landGrapple(p, now)
}

export function landGrapple(p: Body, now: number) {
  if (!p.grappleFlight) return
  p.hook = undefined
  p.grappleFlight = false
  p.ziplineCoast = false
  p.grappleReadyAt = now + 5000
}
