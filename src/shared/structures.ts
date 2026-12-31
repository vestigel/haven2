import { buildingParts, buildings, ground, ladders, parts, type Part } from './map.ts'
import {
  advanceDrop,
  landingHeight,
  panelPose,
  strikeTime,
  struckPanel,
  sweptBox,
  type Topple,
} from './fall.ts'
import { overlap, type Box, type Point } from './math.ts'
import { BUILDING_RESET, hitbox, isVehicle, type Input, type Body, type SceneState } from './state.ts'
import type { Simulation } from './simulation.ts'

function adjacent(a: Part, b: Part) {
  const x = (a.w + b.w) / 2 - Math.abs(a.x - b.x)
  const z = (a.d + b.d) / 2 - Math.abs(a.z - b.z)
  return x >= -0.001 && z >= -0.001 && (x > 0.01 || z > 0.01)
}

// Walk the original supports in perimeter order, including the seam between
// the last and first walls. Purpose-built entrances carry no panel load.
const perimeters = buildingParts.map((panels, id) => {
  const b = buildings[id]
  const rows = Array.from({ length: b.floors }, (): Part[] => [])
  for (const p of panels) if (p.kind === 'wall') rows[p.level].push(p)
  const angle = (p: Part) => Math.atan2(p.x - b.x, p.z - b.z)
  for (const row of rows) row.sort((a, b) => angle(a) - angle(b))
  return rows
})

function checkWalls(id: number, level: number, walls: Part[], load: number) {
  const ring = perimeters[id][level]
  const missing = ring.length - walls.length
  if (missing < 2) return { failed: false }
  if (!walls.length) return { failed: true }

  const b = buildings[id]
  // Spread the displaced load across the surviving supports. Each has
  // reserve capacity for eight extra floors' worth of its normal share.
  let failed = load * missing > 8 * walls.length
  const left = new Set(walls)
  const start = ring.indexOf(walls[0])
  let gap = 0,
    x = 0,
    z = 0
  for (let i = 1; i < ring.length; i++) {
    const p = ring[(start + i) % ring.length]
    if (left.has(p)) {
      gap = 0
      continue
    }
    // A slab bridges a straight opening. Bending grows with the load and
    // the square of the span. Reinforced corners bridge small gaps too.
    gap++
    if (gap >= 4 && load * gap * gap >= 96) failed = true
    // Use the actual locations of lost supports, including the ends of
    // adjacent faces, to direct the top of the building into the opening.
    x += (p.x - b.x) / b.w
    z += (p.z - b.z) / b.d
  }
  // Losing an entire face also fails a short building. A one-panel shop
  // end can be bridged by its two adjacent walls.
  for (const side of [0, 1, 2, 3])
    if (!walls.some((p) => p.side === side) && ring.filter((p) => p.side === side).length >= 2) failed = true
  const length = Math.hypot(x, z)
  const tip = failed && length > 0.01 ? { x: x / length, z: z / length, level } : undefined
  return { failed, tip }
}

function support(id: number, removed: Map<number, number>) {
  const active = buildingParts[id].filter((p) => !removed.has(p.id))
  // Integrate the remaining floor and roof area from the top down. A wall
  // only carries the decks above it, including any added tower storeys.
  const b = buildings[id]
  const load = Array<number>(b.floors + 1).fill(0)
  for (const p of active)
    if (p.kind === 'floor' || p.kind === 'roof') load[p.level] += (p.w * p.d) / (b.w * b.d)
  for (let i = b.floors; i > 0; i--) load[i - 1] += load[i]

  const loose: Part[] = []
  let tip: Topple | undefined
  let supports: Part[] = []
  const decks: Part[][] = []
  function supported(group: Part[], below: Part[], grounded: boolean) {
    if (grounded) return group
    const stable = group.filter((a) => below.some((b) => adjacent(a, b)))
    const pending = new Set(group)
    for (const p of stable) pending.delete(p)
    for (const p of stable) {
      for (const q of pending)
        if (adjacent(p, q)) {
          stable.push(q)
          pending.delete(q)
        }
    }
    loose.push(...pending)
    return stable
  }
  for (let level = 0; level <= buildings[id].floors; level++) {
    const row = active.filter((p) => p.level === level)
    const deck = supported(
      row.filter((p) => p.kind === 'floor' || p.kind === 'roof'),
      supports,
      level === 0,
    )
    decks.push(deck)
    const walls = supported(
      row.filter((p) => p.kind === 'wall'),
      [...deck, ...supports],
      level === 0,
    )
    for (const p of row) if (p.kind === 'entry' && !walls.some((q) => adjacent(p, q))) loose.push(p)
    if (level === buildings[id].floors) break
    const result = checkWalls(id, level, walls, load[level + 1])
    if (result.failed) {
      // Towers also fracture when the supports give way evenly.
      tip = result.tip ?? (b.floors >= 10 ? { x: 0, z: 0, level } : undefined)
      // Keep the sound lower floors and the remaining wall stubs in place.
      loose.push(...active.filter((p) => p.level > level))
      decks.push([])
      break
    }
    supports = walls
  }
  for (const stair of active)
    if (stair.kind === 'stairs' && stair.level + 1 < decks.length) {
      // A flight needs a landing at each end, not just a floor beside it.
      const attached = [-1, 1].every((sign) => {
        const x = stair.x + (sign * stair.w) / 2
        return decks[stair.level + (sign > 0 ? 1 : 0)].some(
          (p) =>
            Math.abs(x - p.x) <= p.w / 2 + 0.001 && Math.abs(stair.z - p.z) < (stair.d + p.d) / 2 - 0.001,
        )
      })
      if (!attached) loose.push(stair)
    }
  return { loose, tip }
}

export function unsupported(id: number, removed: Map<number, number>) {
  return support(id, removed).loose
}

// The simulation owns the falling panels. Clients reuse the original building
// meshes, so a collapse doesn't create hundreds of independently networked bodies.
export function collapse(sim: Simulation, id: number, loading = false) {
  const { loose, tip } = support(id, sim.removed)
  // Repair together so a timer cannot bring back a roof before its supports.
  // A saved collapse can predate some of the storeys. Settle those with
  // the rest of the building without restarting its fall or repair clock.
  let until = loading ? 0 : sim.now + BUILDING_RESET
  for (const p of buildingParts[id]) until = Math.max(until, sim.removed.get(p.id) ?? 0)
  for (const p of buildingParts[id]) if (sim.removed.has(p.id)) sim.removed.set(p.id, until)
  if (!loading && loose.length > 3) sim.fx('debris', loose[0], 2, undefined, 'collapse')
  for (const p of loose) {
    sim.removed.set(p.id, until)
    if (loading) continue
    sim.falling.set(p.id, 0)
    sim.fallOwners.set(p.id, sim.damageOwners.get(id) ?? 0)
  }
  if (tip && !loading && loose.length) sim.collapsePhysics.release(loose, tip, sim.now, sim.toppling)
}

function impactDust(sim: Simulation, building: number, at: Point) {
  // Group nearby strikes into one billow. A long fall can leave a trail of
  // clouds with independent origins and start times, even within one tick.
  if (sim.clouds.some((c) => c.building === building && Math.hypot(c.x - at.x, c.y - at.y, c.z - at.z) < 7))
    return
  sim.clouds.push({ ...at, radius: 6, height: 7, building, start: sim.now })
}

// A tower can shed over a thousand panels. Bin moving targets for this
// tick so each panel only visits the people, vehicles and rubble nearby.
type Target = { box: Box; seen?: number } & ({ body: Body } | { panel: Part; before: Box; after: Box })
function cells(box: Box, visit: (key: number) => void) {
  for (let x = Math.floor((box.x - box.w / 2) / 8); x <= Math.floor((box.x + box.w / 2) / 8); x++)
    for (let z = Math.floor((box.z - box.d / 2) / 8); z <= Math.floor((box.z + box.d / 2) / 8); z++)
      visit(x * 1000 + z)
}

export function dropPanels(sim: Simulation, dt: number) {
  if (!sim.falling.size) return
  sim.collapsePhysics.step(dt)
  const grid = new Map<number, Target[]>()
  function insert(target: Target) {
    cells(target.box, (key) => {
      const list = grid.get(key)
      if (list) list.push(target)
      else grid.set(key, [target])
    })
  }
  for (const b of sim.bodies.values())
    if (b.hp && !b.ride && !b.holder && (b.kind === 'player' || b.kind === 'npc' || isVehicle(b)))
      insert({ body: b, box: hitbox(b) })
  const multiple =
    sim.toppling.size && new Set(Array.from(sim.falling.keys(), (id) => parts[id].building)).size > 1
  for (const [id, drop] of sim.falling) {
    const p = parts[id]
    const next = advanceDrop(drop, dt)
    const tip = sim.toppling.get(id)
    const before = panelPose(p, drop, tip && sim.collapsePhysics.previous(tip))
    const after = panelPose(p, next, tip)
    const path = sweptBox(before, after)
    const hit = tip && struckPanel(sim, p, before, after, path)
    if (hit) {
      // Both panels shatter. Check the struck building's support after this
      // batch of impacts, retaining credit for the original damage.
      sim.breakPart(hit, 'crush', sim.fallOwners.get(id))
      if (tip.motion) sim.collapsePhysics.impulse(tip, after, tip.motion.velocity, -0.5)
      sim.stopFall(id)
      continue
    }
    const bottom = after.y - after.h / 2
    const distance = p.y - p.h / 2 - bottom
    cells(path, (key) => {
      if (!sim.falling.has(id)) return
      for (const target of grid.get(key) ?? []) {
        if ('panel' in target && target.panel.building === p.building) continue
        if (target.seen === id || !overlap(path, target.box)) continue
        target.seen = id
        if ('panel' in target) {
          if (!sim.falling.has(target.panel.id) || strikeTime(before, after, target.before, target.after) > 1)
            continue
          sim.stopFall(target.panel.id)
          sim.stopFall(id)
          if (sim.effects.length < 80) sim.fx('debris', after)
          return
        }
        if (distance > 0.4 && !overlap(before, target.box) && strikeTime(before, after, target.box) <= 1)
          sim.hurt(target.body, Math.min(120, distance * 22), sim.fallOwners.get(id) ?? 0)
      }
    })
    if (!sim.falling.has(id)) continue
    const base = landingHeight(sim, p, before, after)
    if (bottom > base) {
      sim.falling.set(id, next)
      if (multiple) insert({ panel: p, box: path, before, after })
    } else {
      if (tip?.motion && tip.motion.velocity.y < 0)
        sim.collapsePhysics.impulse(tip, after, { x: 0, y: -tip.motion.velocity.y * 0.35, z: 0 })
      sim.stopFall(id)
      const at = { x: after.x, y: base, z: after.z }
      if (p.y - p.h / 2 - base > 0.4) impactDust(sim, p.building, at)
      // Leave room for midair strikes during a burst of ground impacts.
      if (id % 4 === 0 && sim.effects.length < 60) sim.fx('debris', { ...at, y: base + 0.2 })
    }
  }
}

// A rising building owns its ladder before the static wall panels return.
export function ladderTop(s: SceneState, id: number) {
  const l = ladders[id]
  const box = s.rising?.get(id)
  if (!box) return l.anchors.some((anchor) => s.removed.has(anchor)) ? undefined : l.top
  const top = box.y + box.h / 2
  if (top > ground(l.x, l.z, s.craters) + 0.55) return top
}

export function ladderNear(s: SceneState, p: Body) {
  if (p.ride || p.grind || p.held || p.ladder || p.hp <= 0) return 0
  const index = ladders.findIndex((l, id) => {
    if (Math.abs(p.z - l.z) >= 0.85 || p.x >= l.x + 0.8 || p.x <= l.x - 1.65) return false
    const top = ladderTop(s, id)
    if (top === undefined) return false
    const feet = p.y - p.h / 2
    return (
      Math.abs(feet - top) < 0.5 || (p.x > l.x - 0.55 && Math.abs(feet - ground(l.x, l.z, s.craters)) < 0.55)
    )
  })
  return index + 1
}

// Automatic climbing remembers the approach axis, including strafing.
// Players who interact directly can use the usual forward/back controls.
export const CLIMB_SPEED = 9.6
const climbAxes = new WeakMap<Body, { move: number; strafe: number; top: number }>()
export function climb(s: SceneState, p: Body, i: Input, dt: number) {
  if (!p.ladder) {
    if (i.jump || p.vy > 0 || (!i.use && !i.move && !i.strafe)) return false
    const id = ladderNear(s, p)
    if (!id) return false
    const l = ladders[id - 1]
    const top = ladderTop(s, id - 1)!
    if (i.use) {
      climbAxes.set(p, { move: 1, strafe: 0, top })
      i.use = false
    } else {
      const direction = Math.abs(p.y - p.h / 2 - top) < 0.5 ? -1 : 1
      const dx = i.move * Math.sin(i.yaw) + i.strafe * Math.cos(i.yaw)
      const dz = i.strafe * Math.sin(i.yaw) - i.move * Math.cos(i.yaw)
      const fromSide =
        direction > 0 &&
        Math.abs(p.x - l.x) < 0.4 &&
        Math.abs(dx) < 0.1 &&
        Math.abs(dz) > 0.1 &&
        dz * (l.z - p.z) >= 0
      if (dx * direction >= -0.1 && !fromSide) return false
      const scale = direction / Math.hypot(i.move, i.strafe)
      climbAxes.set(p, { move: i.move * scale, strafe: i.strafe * scale, top })
    }
    p.ladder = id
  }
  const l = ladders[p.ladder - 1]
  const top = ladderTop(s, p.ladder - 1)
  if (i.use || i.jump || top === undefined) {
    p.ladder = 0
    p.vx = 4
    p.vy = i.jump ? 6 : 0
    i.jump = i.use = false
    return false
  }
  const axis = climbAxes.get(p) ?? { move: 1, strafe: 0, top }
  const speed = Math.max(-1, Math.min(1, i.move * axis.move + i.strafe * axis.strafe))
  p.x = l.x
  p.z = l.z
  p.vx = p.vz = 0
  p.vy = speed * CLIMB_SPEED
  p.y += top - axis.top + p.vy * dt
  axis.top = top
  p.grounded = false
  const feet = p.y - p.h / 2
  if ((feet >= top && speed > 0) || (feet <= ground(l.x, l.z, s.craters) && speed < 0)) {
    p.x += speed > 0 ? -1.45 : 0.7
    p.y = (speed > 0 ? top : ground(p.x, p.z, s.craters)) + p.h / 2
    p.ladder = 0
    p.vy = 0
    p.grounded = true
  }
  return true
}
