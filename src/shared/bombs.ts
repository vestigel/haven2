import { add, type Box, type Point } from './math.ts'
import { surface } from './map.ts'
import type { Body, SceneState } from './state.ts'

// Only the simulation needs the mount. Clients already receive the resolved
// transform, velocity and target ID in each body update.
type Mount = { part?: number; transit?: number; ground?: boolean; offset?: Point; across?: boolean }
const mounts = new WeakMap<Body, Mount>()
export function detach(b: Body) {
  mounts.delete(b)
  b.target = 0
  b.grounded = false
}

export function stick(b: Body, mount: Mount = {}) {
  mounts.set(b, mount)
  b.vx = b.vy = b.vz = b.pitch = b.roll = 0
  b.grounded = !!mount.ground
}

// Columns of the same YXZ rotation used to draw a vehicle. Pitch on a
// player is aim, so it must not move the point attached to their torso.
function axes(host: Body) {
  const yaw = host.ladder ? -Math.PI / 2 : host.yaw
  const c = Math.cos(yaw),
    s = Math.sin(yaw)
  const pitch = host.kind === 'player' || host.kind === 'boss' ? 0 : host.pitch
  const a = Math.cos(pitch),
    b = Math.sin(pitch),
    d = Math.cos(host.roll),
    e = Math.sin(host.roll)
  return [
    { x: c * d - s * b * e, y: a * e, z: s * d + c * b * e },
    { x: -c * e - s * b * d, y: a * d, z: -s * e + c * b * d },
    { x: -s * a, y: -b, z: c * a },
  ]
}
function align(b: Body, host: Body, offset: Point, across = false) {
  const [x, y, z] = axes(host)
  Object.assign(b, add(add(add(host, x, offset.x), y, offset.y), z, offset.z))
  const axis = across ? x : z
  b.yaw = Math.atan2(axis.x, -axis.z)
  b.pitch = Math.asin(axis.y)
  b.vx = host.vx
  b.vy = host.vy
  b.vz = host.vz
}
export function followBomb(b: Body, s: SceneState) {
  const mount = mounts.get(b)
  if (!mount) return false
  const host = s.bodies.get(b.target)
  if (
    (mount.part !== undefined && s.removed.has(mount.part)) ||
    (mount.transit !== undefined && s.earth.transit.missing(mount.transit)) ||
    (mount.offset && !host)
  ) {
    detach(b)
    return false
  }
  if (host && mount.offset) {
    align(b, host, mount.offset, mount.across)
  } else if (mount.ground) b.y = surface(b.x, b.z, s.earth, b.y) + b.h / 2
  return true
}

// Snap the small bomb back out to the closest face before pinning it.
// Test rotated vehicles in local space so corner hits don't float in air.
export function stickFace(b: Body, box: Box, mount: Mount = {}, host?: Body) {
  const x = b.x - box.x,
    y = b.y - box.y,
    z = b.z - box.z
  const w = (box.w + b.w) / 2,
    h = (box.h + b.h) / 2,
    d = (box.d + b.d) / 2
  if (Math.abs(x) > w + d || Math.abs(z) > w + d || Math.abs(y) > h + d) return false
  const project = (axis: Point) => x * axis.x + y * axis.y + z * axis.z
  const frame = host && axes(host)
  const local = frame ? { x: project(frame[0]), y: project(frame[1]), z: project(frame[2]) } : { x, y, z }
  const dx = w - Math.abs(local.x),
    dy = h - Math.abs(local.y),
    dz = d - Math.abs(local.z)
  if (Math.min(dx, dy, dz) < 0) return false
  const face = dx < dy && dx < dz ? 'x' : dy < dz ? 'y' : 'z'
  local[face] = (local[face] < 0 ? -1 : 1) * (face === 'x' ? w : face === 'y' ? h : d)
  const across = face === 'z'
  if (host) {
    b.target = host.id
    stick(b, { offset: local, across })
    align(b, host, local, across)
  } else {
    stick(b, mount)
    b.yaw = across ? Math.PI / 2 : 0
    Object.assign(b, add(box, local))
  }
  return true
}
