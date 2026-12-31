export type Point = { x: number; y: number; z: number }
export type Box = Point & { w: number; h: number; d: number }
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const angle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
export const forward = (yaw: number, pitch = 0) => ({
  x: Math.sin(yaw) * Math.cos(pitch),
  y: Math.sin(pitch),
  z: -Math.cos(yaw) * Math.cos(pitch),
})
export const add = (a: Point, b: Point, t = 1) => ({ x: a.x + b.x * t, y: a.y + b.y * t, z: a.z + b.z * t })
export function random(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}
export const overlap = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) * 2 < a.w + b.w &&
  Math.abs(a.y - b.y) * 2 < a.h + b.h &&
  Math.abs(a.z - b.z) * 2 < a.d + b.d
export function rayBox(o: Point, v: Point, b: Box, limit: number) {
  let near = 0,
    far = limit
  for (const axis of ['x', 'y', 'z'] as const) {
    const r = (axis === 'x' ? b.w : axis === 'y' ? b.h : b.d) * 0.5
    const t = b[axis] - o[axis],
      u = v[axis] || 1e-9
    const a = (t - r) / u,
      c = (t + r) / u
    near = Math.max(near, Math.min(a, c))
    far = Math.min(far, Math.max(a, c))
    if (far < near) return Infinity
  }
  return near
}

export const position = ({ x, y, z }: Point) => ({ x, y, z })
export const facing = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z)

// As with rayBox, a ray starting inside the shape hits it immediately.
export function raySphere(o: Point, direction: Point, sphere: Box) {
  const x = sphere.x - o.x,
    y = sphere.y - o.y,
    z = sphere.z - o.z
  const along = x * direction.x + y * direction.y + z * direction.z
  const delta = along ** 2 + (sphere.w / 2) ** 2 - x * x - y * y - z * z
  if (delta < 0 || along + Math.sqrt(delta) < 0) return Infinity
  return Math.max(0, along - Math.sqrt(delta))
}

export function boxDistanceSquared(point: Point, box: Box) {
  const dx = Math.max(0, Math.abs(point.x - box.x) - box.w / 2)
  const dy = Math.max(0, Math.abs(point.y - box.y) - box.h / 2)
  const dz = Math.max(0, Math.abs(point.z - box.z) - box.d / 2)
  return dx * dx + dy * dy + dz * dz
}

export function touchesSphere(sphere: Box, box: Box) {
  return boxDistanceSquared(sphere, box) <= (sphere.w / 2) ** 2
}
