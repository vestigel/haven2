import { buildings, ground, nearby, storey, type Part } from './map.ts'
import { rayBox, type Box } from './math.ts'
import type { SceneState } from './state.ts'

// Unit vector toward the failed face and the storey where the span broke free.
export type Topple = { x: number; z: number; level: number }

export function advanceDrop(drop: number, dt: number) {
  return (Math.sqrt(drop) + Math.sqrt(19 / 2) * dt) ** 2
}

// The same transform drives the instanced meshes, camera and server contacts.
// Drop is the free-fall distance (½gt²), shared by all panels in a span.
export function panelPose(p: Part, drop: number, tip?: Topple) {
  if (!tip) return { x: p.x, y: p.y - drop, z: p.z, w: p.w, h: p.h, d: p.d, angle: 0 }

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
