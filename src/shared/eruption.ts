import { EARTH_LIFT_MS, EARTH_RISE_MS } from './earth.ts'
import { panelPose, strikeTime, sweptBox } from './fall.ts'
import { bounds, buildingParts, nearby, parts, RESTORE_MS, surface, wedges } from './map.ts'
import { boxDistanceSquared, mix, type Box, type Point } from './math.ts'
import { hideNuke, levelBuildings } from './nuke.ts'
import type { Simulation } from './simulation.ts'
import { ballHolding, BUILDING_RESET, hitbox, type Body, type Power } from './state.ts'
import {
  BALL_RADIUS,
  BASE,
  ERUPTION_MS,
  GROW_MS,
  PEAK,
  RIM,
  RUMBLE_MS,
  ballPosition,
  footprint,
  inFlow,
  profile,
  volcanoScale,
  type LavaBall,
  type Volcano,
} from './volcano.ts'

export function erupt(s: Simulation, power: Power, target: Body) {
  // Never cut an eruption short or start sinking halfway through an Earth Rise.
  const resetAt = s.earthRiseAt + (power.until > s.earthRiseAt - EARTH_LIFT_MS ? EARTH_RISE_MS : 0)
  s.earth.volcanoes.push({
    x: target.x,
    z: target.z,
    start: s.now,
    resetAt,
    owner: power.owner,
    target: target.id,
    cleared: false,
    brokenRamps: [],
    nextShot: s.now + RUMBLE_MS + GROW_MS + 500 + s.rng() * 1500,
    balls: [],
  })
}

function clearFootprint(s: Simulation, v: Volcano) {
  v.cleared = true
  const at = { x: v.x, y: 0, z: v.z }
  s.fx('debris', at, 2, undefined, 'collapse')
  // Start reconstruction only once the mountain is back below street level.
  levelBuildings(s, at, v.owner, BASE, v.resetAt + RESTORE_MS)
  for (const part of nearby(v.x, v.z, BASE)) {
    if (part.building >= 0 || !footprint(v, part)) continue
    if (s.breakPart(part, 'crush', v.owner)) s.removed.set(part.id, v.resetAt)
    else s.removed.set(part.id, Math.max(v.resetAt, s.removed.get(part.id)!))
  }
  const transit = s.earth.transit
  for (const hit of transit.targets(v.x, v.z, BASE, true)) {
    if (!footprint(v, hit)) continue
    s.breakTransit(hit, v.owner, at)
    const damage = transit.missing(hit.id)!
    damage.until = Math.max(damage.until, v.resetAt)
    // The bridge animation normally derives the impact time from a one-minute
    // repair. A buried bridge would replay that collapse just before Earth Rise.
    if (damage.impact) {
      damage.impact = undefined
      transit.revision++
    }
  }
  const inside = (p: Point) => Math.hypot(p.x - v.x, p.z - v.z) < BASE
  s.drops = s.drops.filter((drop) => !inside(drop))
  if (s.nuke && !s.nuke.target && inside(s.nuke)) s.nuke = hideNuke(s)
  if (s.marshalDrop && !s.marshalNuke?.target && inside(s.marshalDrop))
    s.marshalDrop = s.marshalNuke = undefined
}

function crushAndBurn(s: Simulation, v: Volcano, rising: boolean) {
  const scale = volcanoScale(v, s.now)
  const hits: Body[] = []
  for (const b of s.bodies.values()) {
    if (ballHolding(s, b) || Math.abs(b.x - v.x) > BASE + 18 + b.w || Math.abs(b.z - v.z) > BASE + 18 + b.d)
      continue
    const feet = b.y - b.h / 2
    if (rising && footprint(v, hitbox(b))) {
      const r = Math.hypot(b.x - v.x, b.z - v.z)
      const top = profile(r) * scale
      if (feet <= top) {
        hits.push(b)
        continue
      }
    }
    if (!inFlow(v, b.x, b.z, s.now)) continue
    const r = Math.hypot(b.x - v.x, b.z - v.z)
    const floor = r <= BASE ? profile(r) : surface(b.x, b.z, s.earth, 0)
    const lava = r <= RIM ? PEAK : floor
    if (feet <= lava + 0.45 && feet + b.h >= floor - 0.2) hits.push(b)
  }
  // Capture everyone before wrecks can eject their passengers.
  for (const b of hits) {
    s.destroyBody(b, v.owner, 'volcano')
    // Keep the victim's camera above the rising rock until respawn.
    if (b.kind === 'player' && !b.hp) b.y = Math.max(b.y, surface(b.x, b.z, s.earth, 0) + b.h / 2)
  }
  if (rising) {
    for (const [id, drop] of s.falling) {
      const box = panelPose(parts[id], drop, s.toppling.get(id))
      if (footprint(v, box) && box.y - box.h / 2 <= profile(Math.hypot(box.x - v.x, box.z - v.z)) * scale)
        s.stopFall(id)
    }
  }
}

function launch(s: Simulation, v: Volcano) {
  const angle = s.rng() * Math.PI * 2
  const speed = 15 + s.rng() * 19
  const ball = {
    start: s.now,
    vx: speed * Math.cos(angle),
    vy: 21 + s.rng() * 16,
    vz: speed * Math.sin(angle),
  }
  v.balls.push(ball)
  // Occasional pairs separated by longer, irregular pauses.
  v.nextShot = s.now + (s.rng() < 0.22 ? 400 : 1600) + s.rng() * 2200
  s.fx('launch', ballPosition(v, ball, s.now))
}

function impact(s: Simulation, at: Point, v: Volcano) {
  const { owner } = v
  // The molten core destroys even tanks, held objects and gravity balls.
  // The surrounding blast also excavates the ground and damages nearby walls.
  const hits = [...s.bodies.values()].filter(
    (b) => !ballHolding(s, b) && boxDistanceSquared(at, hitbox(b)) <= 16,
  )
  for (const b of hits) s.destroyBody(b, owner, 'volcano')
  for (const p of nearby(at.x, at.z, 4, at.y, 4))
    if (boxDistanceSquared(at, p) <= 16) s.breakPart(p, 'blast', owner)
  for (const [id, drop] of s.falling)
    if (boxDistanceSquared(at, panelPose(parts[id], drop, s.toppling.get(id))) <= 16) s.stopFall(id)
  for (const [id, box] of s.rising) {
    if (boxDistanceSquared(at, box) > 16) continue
    s.rising.delete(id)
    for (const p of buildingParts[id]) s.removed.set(p.id, s.now + BUILDING_RESET)
  }
  for (const ramp of wedges)
    if (
      Math.abs(at.x - ramp.x) <= ramp.w / 2 + BALL_RADIUS &&
      Math.abs(at.z - ramp.z) <= ramp.d / 2 + BALL_RADIUS &&
      Math.abs(at.y - ramp.top(at.z)) <= 4 &&
      !v.brokenRamps.includes(ramp.id)
    )
      v.brokenRamps.push(ramp.id)
  s.explode(at, 9, owner)
}

// Sweep the entire flight segment so a thin roof or a moving vehicle can
// intercept a fast ball before it hits the street.
function fly(s: Simulation, v: Volcano, ball: LavaBall, previous: number) {
  if (s.now - ball.start > 9000) return false
  const size = BALL_RADIUS * 2
  const shape = (time: number) => ({ ...ballPosition(v, ball, time), w: size, h: size, d: size })
  let time = Math.max(ball.start, previous)
  let from = shape(time)
  while (time < s.now) {
    time = Math.min(s.now, time + 100)
    const to = shape(time)
    const path = sweptBox(from, to)
    const reach = Math.max(path.w, path.d) / 2
    let first = Infinity
    function check(box: Box) {
      if (Math.abs(box.x - path.x) * 2 > path.w + box.w || Math.abs(box.y - path.y) * 2 > path.h + box.h)
        return
      first = Math.min(first, strikeTime(from, to, box))
    }
    for (const p of nearby(path.x, path.z, reach, path.y, path.h / 2)) if (!s.removed.has(p.id)) check(p)
    for (const hit of s.earth.transit.targets(path.x, path.z, reach)) check(hit)
    for (const [id, drop] of s.falling) check(panelPose(parts[id], drop, s.toppling.get(id)))
    for (const box of s.rising.values()) check(box)
    for (const b of s.bodies.values()) if (!ballHolding(s, b)) check(hitbox(b))
    if (to.y - BALL_RADIUS <= surface(to.x, to.z, s.earth, to.y + BALL_RADIUS)) first = Math.min(first, 1)
    if (first <= 1) {
      impact(s, { x: mix(from.x, to.x, first), y: mix(from.y, to.y, first), z: mix(from.z, to.z, first) }, v)
      return false
    }
    if (to.x < bounds.west || to.x > bounds.east || to.z < bounds.north || to.z > bounds.south) return false
    from = to
  }
  return true
}

export function updateVolcanoes(s: Simulation, previous: number) {
  for (const v of s.earth.volcanoes) {
    if (s.now <= v.start + RUMBLE_MS) continue
    const rising = !v.cleared || previous < v.start + RUMBLE_MS + GROW_MS
    if (!v.cleared) clearFootprint(s, v)
    const active = s.now < v.start + ERUPTION_MS
    if (rising || active) crushAndBurn(s, v, rising)
    if (v.balls.length) v.balls = v.balls.filter((b) => fly(s, v, b, previous))
    if (active && s.now >= v.nextShot) launch(s, v)
  }
}
