import { panelPose } from './fall.ts'
import { destroyBall } from './gravity.ts'
import { bounds, terrainHeight, mapDepth, mapWidth, nearby, parts, terrainBottom } from './map.ts'
import { add, forward, rayBox, type Box, type Point } from './math.ts'
import type { Simulation } from './simulation.ts'
import { ballHolding, hitbox, type Body, type Power } from './state.ts'
import { derail } from './train.ts'

export const laserRange = Math.hypot(mapWidth, mapDepth)

// Match the player model's head pivot, pitch and eye spacing.
export function playerEye(p: Body, side: number) {
  const tilt = p.pitch * 0.61
  const eye = add(p, forward(p.yaw), 0.18 * Math.cos(tilt) - 0.185 * Math.sin(tilt))
  eye.y += 0.545 + 0.185 * Math.cos(tilt) + 0.18 * Math.sin(tilt)
  return add(eye, forward(p.yaw + Math.PI / 2), side * 0.086)
}

function dig(s: Simulation, from: Point, dir: Point, owner: number) {
  // Bore along the beam itself, skipping air in previously dug passages.
  let cuts = 0
  for (let t = 0; t < laserRange && cuts < 5; t += 0.5) {
    const at = add(from, dir, t)
    if (at.x < bounds.west || at.x > bounds.east || at.z < bounds.north || at.z > bounds.south) break
    if (at.y < terrainBottom || (at.y > 0 && dir.y >= 0)) break
    if (at.y > 0) continue
    const gap = s.earth.passage(at.x, at.z, at.y)
    if (at.y > (gap?.floor ?? terrainHeight(at.x, at.z))) continue
    if (s.dig(at, 3, owner)) {
      if (!cuts) s.fx('hit', at)
      cuts++
    } else break
    t += 1.5
  }
}

export function fireEyes(s: Simulation, p: Body, power: Power, direction: Point) {
  power.beam = { direction, until: s.now + 200 }
  p.cooldown = 0.15
  const eyes = [playerEye(p, -1), playerEye(p, 1)]
  const strikes = (box: Box) => eyes.some((eye) => rayBox(eye, direction, box, laserRange) <= laserRange)
  const from = playerEye(p, 0)
  // Query a narrow corridor through the spatial index, even on diagonal shots.
  for (let t = 0; t < laserRange; t += 12) {
    const at = add(from, direction, t + 6)
    if (at.y < terrainBottom - 8 && direction.y < 0) break
    for (const hit of s.earth.transit.targets(at.x, at.z, 6.2))
      for (const eye of eyes) {
        const distance = rayBox(eye, direction, hit, laserRange)
        if (distance <= laserRange) {
          s.breakTransit(hit, p.id, add(eye, direction, distance))
          break
        }
      }
    for (const part of nearby(at.x, at.z, 6.2, at.y, 6.2))
      if (!s.removed.has(part.id) && strikes(part)) s.breakPart(part, 'blast', p.id)
  }
  for (const [id, drop] of s.falling)
    if (strikes(panelPose(parts[id], drop, s.toppling.get(id)))) s.stopFall(id)
  s.resolveSupport()
  // Resolve both beams together, before wrecks eject riders or explosions move victims.
  const hits = [...s.bodies.values()].filter(
    (b) => b !== p && b.id !== p.ride && !ballHolding(s, b) && strikes(hitbox(b)),
  )
  for (const b of hits) {
    if (!s.bodies.has(b.id)) continue
    if (b.kind === 'train') derail(s, b, p.id)
    else if (b.pieces) destroyBall(s, b)
    else if (b.kind === 'bomb' || b.kind === 'pad') {
      const holder = s.bodies.get(b.holder)
      if (holder) holder.held = 0
      s.bodies.delete(b.id)
      s.queueReplacement(b)
      s.fx('debris', b)
    } else s.hurt(b, b.hp, p.id, 'blast')
  }
  dig(s, from, direction, p.id)
}
