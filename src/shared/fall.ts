import { buildings, ground, nearby, parts, storey, type Part } from './map.ts'
import { add, rayBox, type Box, type Point } from './math.ts'
import type { SceneState } from './state.ts'

// The server sends one rigid transform per section. Positions in the
// intact building are relative to origin, positions in flight to center.
export type Motion = {
  origin: Point
  center: Point
  rotation: Point & { w: number }
  velocity: Point
  spin: Point
}
export type Topple = { x: number; z: number; level: number; motion?: Motion }

export function advanceDrop(drop: number, dt: number) {
  return (Math.sqrt(drop) + Math.sqrt(19 / 2) * dt) ** 2
}

// Columns of the quaternion's rotation matrix, shared by all panels in a
// section. Its transpose takes a weapon ray back to the intact building.
const bases = new WeakMap<Motion, Point[]>()
function basis(m: Motion) {
  let axes = bases.get(m)
  if (!axes) {
    const { x, y, z, w } = m.rotation
    axes = [
      { x: 1 - 2 * (y * y + z * z), y: 2 * (x * y + w * z), z: 2 * (x * z - w * y) },
      { x: 2 * (x * y - w * z), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + w * x) },
      { x: 2 * (x * z + w * y), y: 2 * (y * z - w * x), z: 1 - 2 * (x * x + y * y) },
    ]
    bases.set(m, axes)
  }
  return axes
}

function sectionPose(p: Part, m: Motion) {
  const [a, b, c] = basis(m)
  const x = p.x - m.origin.x,
    y = p.y - m.origin.y,
    z = p.z - m.origin.z
  return {
    x: m.center.x + a.x * x + b.x * y + c.x * z,
    y: m.center.y + a.y * x + b.y * y + c.y * z,
    z: m.center.z + a.z * x + b.z * y + c.z * z,
    w: Math.abs(a.x) * p.w + Math.abs(b.x) * p.h + Math.abs(c.x) * p.d,
    h: Math.abs(a.y) * p.w + Math.abs(b.y) * p.h + Math.abs(c.y) * p.d,
    d: Math.abs(a.z) * p.w + Math.abs(b.z) * p.h + Math.abs(c.z) * p.d,
    angle: 0,
  }
}

// Small unsupported pieces tumble around their own center as they drop.
function looseAngle(p: Part, drop: number) {
  return Math.min(0.65, drop * 0.09) * Math.sin(p.id * 19)
}

export function fallingHit(s: SceneState, eye: Point, front: Point, limit: number) {
  if (!s.falling?.size) return
  const rays = new Map<Motion, { from: Point; dir: Point }>()
  let hit: Part | undefined
  for (const [id, drop] of s.falling) {
    const p = parts[id]
    const tip = s.toppling?.get(id)
    const m = tip?.motion
    let t: number
    if (m) {
      let ray = rays.get(m)
      if (!ray) {
        const [a, b, c] = basis(m)
        const local = (v: Point) => ({
          x: v.x * a.x + v.y * a.y + v.z * a.z,
          y: v.x * b.x + v.y * b.y + v.z * b.z,
          z: v.x * c.x + v.y * c.y + v.z * c.z,
        })
        ray = { from: add(m.origin, local(add(eye, m.center, -1))), dir: local(front) }
        rays.set(m, ray)
      }
      t = rayBox(ray.from, ray.dir, p, limit)
    } else if (!tip) {
      const angle = looseAngle(p, drop)
      const cos = Math.cos(angle),
        sin = Math.sin(angle)
      const local = ({ x, y, z }: Point) => ({ x: x * cos + y * sin, y: y * cos - x * sin, z })
      const offset = add(eye, p, -1)
      offset.y += drop
      t = rayBox(add(p, local(offset)), local(front), p, limit)
    } else t = rayBox(eye, front, panelPose(p, drop, tip), limit)
    if (t < limit) {
      hit = p
      limit = t
    }
  }
  if (hit) return { part: hit, distance: limit }
}

export function panelPose(p: Part, drop: number, tip?: Topple) {
  if (tip?.motion) return sectionPose(p, tip.motion)
  if (!tip) {
    const angle = looseAngle(p, drop)
    const c = Math.cos(angle),
      s = Math.abs(Math.sin(angle))
    return { x: p.x, y: p.y - drop, z: p.z, w: c * p.w + s * p.h, h: s * p.w + c * p.h, d: p.d, angle }
  }

  // Older rooms only send an axis and drop distance during a rollout.
  const b = buildings[p.building]
  const { x, z, level } = tip
  const base = b.base + level * storey
  const radius = (Math.abs(x) * b.w + Math.abs(z) * b.d) / 2
  const along = (p.x - b.x) * x + (p.z - b.z) * z
  const height = p.y - base
  // Tip as one piece. The leading edge crushes down while the upper
  // storeys swing out over it. After a quarter turn the rubble drops freely.
  const turn = 1.5 * Math.max(radius, (b.floors - level) * storey)
  const progress = Math.min(1, drop / turn)
  const angle = (Math.PI / 2) * progress
  const sin = Math.sin(angle)
  const cos = Math.cos(angle)
  const shift = height * sin + (radius - along) * (1 - cos)
  const sink = radius * progress + Math.max(0, drop - turn)
  // Project the rotated panel onto the world axes for collision tests.
  const cross = Math.abs(x * z) * (1 - cos)
  return {
    x: p.x + x * shift,
    y: base + height * cos - along * sin - sink,
    z: p.z + z * shift,
    w: (1 - x * x * (1 - cos)) * p.w + Math.abs(x) * sin * p.h + cross * p.d,
    h: (Math.abs(x) * p.w + Math.abs(z) * p.d) * sin + cos * p.h,
    d: (1 - z * z * (1 - cos)) * p.d + Math.abs(z) * sin * p.h + cross * p.w,
    angle,
  }
}

// A falling section can clear a surviving deck or the deck can be lost in
// a second collapse. Only look up the floor when its elevation is crossed.
export function landingHeight(state: SceneState, p: Part, before: Box, after: Box) {
  const base = ground(after.x, after.z, state.craters)
  const previous = before.y - before.h / 2
  const foundation = buildings[p.building].base
  const level = Math.floor((previous - foundation + 0.001) / storey)
  const y = foundation + level * storey
  if (y > base && after.y - after.h / 2 <= y && level <= (state.toppling?.get(p.id)?.level ?? p.level)) {
    for (const q of nearby(after.x, after.z, 0, y, 0.001))
      if (q.building === p.building && q.kind === 'floor' && q.level === level && !state.removed.has(q.id))
        return y
  }
  return base
}

// Include the path between ticks. A fast roof can cross a whole wall
// between samples, especially as a tall tower nears the ground.
export function sweptBox(a: Box, b: Box): Box {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    z: (a.z + b.z) / 2,
    w: Math.abs(b.x - a.x) + Math.max(a.w, b.w),
    h: Math.abs(b.y - a.y) + Math.max(a.h, b.h),
    d: Math.abs(b.z - a.z) + Math.max(a.d, b.d),
  }
}

export function strikeTime(from: Box, to: Box, target: Box, end = target) {
  const delta = {
    x: to.x - from.x - (end.x - target.x),
    y: to.y - from.y - (end.y - target.y),
    z: to.z - from.z - (end.z - target.z),
  }
  return rayBox(
    from,
    delta,
    {
      x: target.x,
      y: target.y,
      z: target.z,
      w: Math.max(target.w, end.w) + Math.max(from.w, to.w),
      h: Math.max(target.h, end.h) + Math.max(from.h, to.h),
      d: Math.max(target.d, end.d) + Math.max(from.d, to.d),
    },
    1,
  )
}

export function struckPanel(state: SceneState, p: Part, from: Box, to: Box, path: Box) {
  const b = buildings[p.building]
  const { x, y, z, w, h, d } = path
  // Skip the spatial index until the panel leaves its own footprint.
  if (Math.abs(x - b.x) + w / 2 <= b.w / 2 && Math.abs(z - b.z) + d / 2 <= b.d / 2) return
  let hit: Part | undefined
  let first = Infinity
  for (const q of nearby(x, z, Math.max(w, d) / 2, y, h / 2)) {
    if (q.building < 0 || q.building === p.building || state.removed.has(q.id)) continue
    const time = strikeTime(from, to, q)
    if (time < first) {
      first = time
      hit = q
    }
  }
  return hit
}
