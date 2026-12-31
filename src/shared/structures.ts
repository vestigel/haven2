import { buildingParts, buildings, ground, ladders, parts, storey, type Part } from './map.ts'
import {
  advanceDrop,
  landingDeck,
  panelPose,
  strikeTime,
  struckPanel,
  sweptBox,
  type Topple,
} from './fall.ts'
import { clamp, overlap, type Box, type Point } from './math.ts'
import { BUILDING_RESET, hitbox, isVehicle, type Input, type Body, type SceneState } from './state.ts'
import type { Simulation } from './simulation.ts'

function adjacent(a: Part, b: Part) {
  const x = (a.w + b.w) / 2 - Math.abs(a.x - b.x)
  const z = (a.d + b.d) / 2 - Math.abs(a.z - b.z)
  return x >= -0.001 && z >= -0.001 && (x > 0.01 || z > 0.01)
}

// Each wall carries the strip of slab nearest it (its tributary area).
// Use the original plan at every height so a missing column has the same
// boundary on every floor, even after the room reloads a partial collapse.
const bearing: Part[] = []
const columns: Part[][] = []
const perimeters = buildingParts.map((panels, id) => {
  const b = buildings[id]
  const ring = panels.filter((p) => !p.level && (p.kind === 'wall' || p.kind === 'entry'))
  const angle = (p: Part) => Math.atan2(p.x - b.x, p.z - b.z)
  ring.sort((a, b) => angle(a) - angle(b))
  for (const p of panels) {
    let best = Infinity
    for (const q of ring) {
      const d = (p.x - q.x) ** 2 + (p.z - q.z) ** 2
      if (d < best) {
        best = d
        bearing[p.id] = q
      }
    }
  }
  for (const p of panels)
    if (p.kind === 'wall') {
      const column = (columns[bearing[p.id].id] ??= [])
      column[p.level] = p
    }
  return ring
})

type Failure = { panels: Part[]; tip: Topple }

function failures(id: number, level: number, walls: Part[], above: Part[]): Failure[] {
  const ring = perimeters[id]
  const b = buildings[id]
  const standing = new Set(walls.map((p) => bearing[p.id]))
  // A lintel bridges the entrance while either jamb survives.
  if (!level)
    for (const [i, p] of ring.entries())
      if (
        p.kind === 'entry' &&
        (standing.has(ring[(i + 1) % ring.length]) || standing.has(ring[(i + ring.length - 1) % ring.length]))
      )
        standing.add(p)
  if (ring.length - standing.size < 2 || !above.length) return []
  if (!standing.size) return [{ panels: above, tip: { x: 0, z: 0, level } }]

  // Compare the weight still above this storey with the capacity of its
  // remaining supports. An already detached wing no longer loads the frame.
  let load = 0,
    mx = 0,
    mz = 0
  for (const p of above) {
    if (p.kind !== 'floor' && p.kind !== 'roof') continue
    const area = (p.w * p.d) / (b.w * b.d)
    load += area
    mx += area * (p.x - b.x)
    mz += area * (p.z - b.z)
  }
  const fraction = standing.size / ring.length
  const capacity = fraction * (b.floors - level + 8)
  // Even a strong frame cannot balance a load whose center is beyond
  // its outside supports. Test the perimeter chords across the gaps.
  const cx = load ? mx / load : 0,
    cz = load ? mz / load : 0
  const rim = ring.filter((q) => standing.has(q))
  const overhang = rim.some((p, i) => {
    const q = rim[(i + 1) % rim.length]
    const dx = q.x - p.x,
      dz = q.z - p.z
    const moment = (p.z - b.z - cz) * dx - (p.x - b.x - cx) * dz
    return moment < -0.5 * Math.hypot(dx, dz)
  })
  if (load > capacity || standing.size < 2 || overhang) {
    // The offset between load and reaction gives the overturning moment.
    // Balanced failures drop vertically. A few isolated stubs offer very
    // little leverage even if they are all on one side.
    let x = cx,
      z = cz
    for (const p of standing) {
      x -= (p.x - b.x) / standing.size
      z -= (p.z - b.z) / standing.size
    }
    x /= b.w / 2
    z /= b.d / 2
    const offset = Math.hypot(x, z)
    const lean = clamp((offset - 0.1) / 0.5, 0, 1) * Math.min(1, fraction / 0.3)
    const scale = offset ? lean / offset : 0
    return [{ panels: above, tip: { x: x * scale, z: z * scale, level } }]
  }

  return localFailures(id, level, standing, above)
}

function localFailures(id: number, level: number, standing: Set<Part>, above: Part[]) {
  const ring = perimeters[id]
  const b = buildings[id]
  // Sound parts of the frame can still carry their loads. Test contiguous
  // openings independently, wrapping across corners and the perimeter seam.
  const result: Failure[] = []
  const start = ring.findIndex((p) => standing.has(p))
  const gap = new Set<Part>()
  for (let i = 1; i <= ring.length; i++) {
    const p = ring[(start + i) % ring.length]
    if (!standing.has(p)) {
      gap.add(p)
      continue
    }
    if (gap.size >= 2) {
      const lostFace = [0, 1, 2, 3].some((side) => {
        const face = ring.filter((q) => q.side === side)
        return face.length >= 2 && face.every((q) => gap.has(q))
      })
      // Bending grows with the number of storeys carried and span squared.
      // Local shear takes only the columns and slab strips over the opening.
      const panels = above.filter((q) => gap.has(bearing[q.id]))
      const floors = new Set(
        panels.filter((q) => q.kind === 'floor' || q.kind === 'roof').map((q) => q.level),
      ).size
      if (panels.length && (lostFace || (gap.size >= 3 && floors * gap.size ** 2 >= 96))) {
        let x = 0,
          z = 0
        for (const q of gap) {
          x += [0, 1, 0, -1][q.side]
          z += [1, 0, -1, 0][q.side]
        }
        const reach = 4 * gap.size
        const lean = Math.min(0.4, (reach / Math.sqrt(b.w * b.d)) * 0.3) / gap.size
        result.push({ panels, tip: { x: x * lean, z: z * lean, level } })
      }
    }
    gap.clear()
  }
  return result
}

function checkFrame(id: number, active: Part[], loose: Set<Part>, breaks: Failure[]) {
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
    for (const p of pending) loose.add(p)
    return stable
  }
  for (let level = 0; level <= buildings[id].floors; level++) {
    const row = active.filter((p) => p.level === level && !loose.has(p))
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
    for (const p of row) if (p.kind === 'entry' && !walls.some((q) => adjacent(p, q))) loose.add(p)
    if (level === buildings[id].floors) break
    if (walls.length < perimeters[id].length) {
      const above = active.filter((p) => p.level > level && !loose.has(p))
      for (const failure of failures(id, level, walls, above)) {
        for (const p of failure.panels) loose.add(p)
        breaks.push(failure)
      }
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
      if (!attached) loose.add(stair)
    }
}

function support(id: number, removed: Map<number, number>) {
  let active = buildingParts[id].filter((p) => !removed.has(p.id))
  const loose = new Set<Part>()
  const breaks: Failure[] = []
  // Shedding weight high up can move the load center past a lower pier.
  // Settle this now so the surviving frame is stable on the next hit or reload.
  while (active.length) {
    const before = loose.size
    checkFrame(id, active, loose, breaks)
    if (before === loose.size) break
    active = active.filter((p) => !loose.has(p))
  }
  return { loose: [...loose], breaks }
}

export function unsupported(id: number, removed: Map<number, number>) {
  return support(id, removed).loose
}

// The simulation owns the falling panels. Clients reuse the original building
// meshes, so a collapse doesn't create hundreds of independently networked bodies.
export function collapse(sim: Simulation, id: number, loading = false) {
  const { loose, breaks } = support(id, sim.removed)
  // Repair together so a timer cannot bring back a roof before its supports.
  // A saved collapse can predate some of the storeys. Settle those with
  // the rest of the building without restarting its fall or repair clock.
  let until = loading ? 0 : sim.now + BUILDING_RESET
  for (const p of buildingParts[id]) until = Math.max(until, sim.removed.get(p.id) ?? 0)
  for (const p of buildingParts[id]) if (sim.removed.has(p.id)) sim.removed.set(p.id, until)
  if (!loading && loose.length) sim.fx('debris', loose[0], loose.length > 3 ? 2 : 1, undefined, 'collapse')
  for (const p of loose) {
    sim.removed.set(p.id, until)
    if (loading) continue
    sim.falling.set(p.id, 0)
    sim.fallOwners.set(p.id, sim.damageOwners.get(id) ?? 0)
  }
  if (!loading)
    for (const { panels, tip } of breaks) {
      if (tip.x || tip.z || buildings[id].floors >= 10)
        sim.collapsePhysics.release(panels, tip, sim.now, sim.toppling)
    }
}

function impactDust(sim: Simulation, building: number, at: Point) {
  // Group nearby strikes into one billow. A long fall can leave a trail of
  // clouds with independent origins and start times, even within one tick.
  if (sim.clouds.some((c) => c.building === building && Math.hypot(c.x - at.x, c.y - at.y, c.z - at.z) < 7))
    return
  // The landing can be a street away from the initial failure.
  sim.fx('debris', at, 1, undefined, 'collapse')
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
        // Tipping panels can sweep sideways before they drop. A player already
        // touching a section when it breaks should still take one impact.
        const travel = Math.hypot(after.x - p.x, after.z - p.z, Math.max(0, distance))
        if (travel < 0.4 || strikeTime(before, after, target.box) > 1) continue
        const victim = target.body
        if (victim.kind === 'player') {
          let struck = sim.panelHits.get(id)
          if (struck?.has(victim.id)) continue
          if (!struck) sim.panelHits.set(id, (struck = new Set()))
          struck.add(victim.id)
        } else if (overlap(before, target.box)) continue
        const owner = sim.fallOwners.get(id) ?? 0
        sim.hurt(victim, Math.min(120, travel * 22), owner === victim.id ? 0 : owner)
      }
    })
    if (!sim.falling.has(id)) continue
    const deck = landingDeck(sim, p, before, after)
    const terrain = ground(after.x, after.z, sim.craters)
    const base = deck ? Math.max(terrain, deck.y + deck.h / 2) : terrain
    if (bottom > base) {
      sim.falling.set(id, next)
      if (multiple) insert({ panel: p, box: path, before, after })
    } else {
      // A short fall can be caught by the next floor. A hard, downward
      // strike punches through that tile and can buckle its support below.
      // Recheck the frame after the batch, as for a neighboring building.
      if (
        deck &&
        deck.level > 0 &&
        tip?.motion &&
        deck.level <= tip.level &&
        distance > 2 * storey &&
        tip.motion.velocity.y < -16
      ) {
        const owner = sim.fallOwners.get(id)
        sim.breakPart(deck, 'crush', owner)
        const pier = bearing[deck.id]
        if (adjacent(deck, pier)) {
          const wall = columns[pier.id]?.[deck.level - 1]
          if (wall) sim.breakPart(wall, 'crush', owner)
        }
      }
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
