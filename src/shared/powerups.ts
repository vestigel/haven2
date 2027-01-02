import { landGrapple } from './grapple.ts'
import { bounds, nearby, surface, wadingFloor } from './map.ts'
import { add, dist, forward, position } from './math.ts'
import { nearestOpponent } from './nuke.ts'
import { erupt } from './eruption.ts'
import { integrate } from './physics.ts'
import { spawnRobot, updateRobot } from './robot.ts'
import type { Simulation } from './simulation.ts'
import { clear } from './spawn.ts'
import {
  DROP_LIFETIME,
  powerDuration,
  powerOn,
  restrained,
  type Body,
  type Power,
  type PowerKind,
  type Input,
} from './state.ts'
import { detachHeld, release } from './weapons.ts'

const kinds = ['mob', 'freeze', 'night', 'robot', 'winter', 'volcano'] as const
const dropChance = 0.15

export function dropPower(s: Simulation, npc: Body) {
  const robot = npc.kind === 'robot'
  if (!robot) {
    if (npc.summonedFor || s.powers.some((power) => power.kind === 'night')) return
    if (s.rng() >= dropChance) return
  }
  const kind = robot ? 'eyes' : kinds[Math.floor(s.rng() * kinds.length)]
  const at = position(npc)
  if (robot) at.y = npc.y - npc.h / 2 + 1
  s.drops.push({ ...at, kind, until: s.now + DROP_LIFETIME })
}

// Try several staggered rings so a wall or a cliff doesn't swallow half the crowd.
function summon(s: Simulation, target: Body) {
  let count = 0
  for (let i = 0; i < 72 && count < 18; i++) {
    const at = add(target, forward(i * 2.4), 9 + (i % 5) * 2)
    if (
      at.x < bounds.west + 1 ||
      at.x > bounds.east - 1 ||
      at.z < bounds.north + 1 ||
      at.z > bounds.south - 1
    )
      continue
    at.y = surface(at.x, at.z, s.earth, target.y) + 0.87
    if (!clear(s, at, 0.55)) continue
    const n = s.create('npc', at.x, at.y, at.z, 0.68, 1.74, 0.68, count % 7)
    n.summonedFor = target.id
    n.cooldown = 0.6 + (count % 6) * 0.18
    count++
  }
}

function freeze(s: Simulation, p: Body, power: Power) {
  release(s, p, false)
  // Riders inherit a transform but retain their pre-boarding contact flag.
  if (p.ride || p.ladder || p.grind || p.hook) p.grounded = false
  if (p.ride) s.interact(p)
  p.ladder = 0
  p.grind = p.hook = undefined
  landGrapple(p, s.now)
  p.vx = p.vz = 0
  p.vy = Math.min(p.vy, 0)
  if (!p.grounded) power.until = 0
}

export function restrainedStep(s: Simulation, p: Body, i: Input, dt: number, ice?: Power) {
  s.queuedFire.delete(p.id)
  i.jump = i.use = i.respawn = false
  // In a falling net, gravity and collisions alone change the captured velocity.
  if (ice || p.netUntil) {
    p.vx = p.vz = 0
    p.vy = Math.min(0, p.vy)
  }
  integrate(p, s, dt, () => false)
  if (!p.grounded) return
  if (ice && !ice.until) {
    ice.until = s.now + powerDuration.freeze
    s.fx('hit', p)
  }
  if (p.netUntil === 0) {
    p.vx = p.vy = p.vz = 0
    p.netUntil = s.now + 10_000
    s.fx('hit', p)
  }
}

function endPower(s: Simulation, power: Power) {
  if (power.kind === 'mob') {
    for (const b of s.bodies.values()) {
      if (b.summonedFor !== power.target) continue
      if (b.holder) detachHeld(s, b)
      s.bodies.delete(b.id)
    }
  }
  if (power.kind === 'night') {
    for (const b of s.bodies.values())
      if (b.kind === 'npc' && !b.summonedFor && b.aggressor === power.target) b.aggressor = b.swing = 0
  }
  s.powers.splice(s.powers.indexOf(power), 1)
}

export function expirePowers(s: Simulation) {
  // Once picked up, the Marshal's strike finishes its own countdown.
  if (!s.marshalNuke?.target && s.marshalDrop?.until !== undefined && s.now >= s.marshalDrop.until)
    s.marshalDrop = s.marshalNuke = undefined
  for (let i = s.drops.length - 1; i >= 0; i--) if (s.drops[i].until <= s.now) s.drops.splice(i, 1)
  for (let i = s.powers.length - 1; i >= 0; i--) {
    const power = s.powers[i]
    const target = s.bodies.get(power.target)
    if (power.robot) continue
    if (!s.inputs.has(power.owner) || !target) {
      endPower(s, power)
      continue
    }
    if ((power.until && power.until <= s.now) || (power.kind === 'freeze' && !target.hp)) endPower(s, power)
  }
}

function activate(s: Simulation, kind: PowerKind, owner: Body, target: Body) {
  const previous = kind !== 'robot' && powerOn(s, target.id, kind)
  if (previous) endPower(s, previous)
  const until = kind === 'robot' ? 0 : s.now + powerDuration[kind]
  const power: Power = { kind, owner: owner.id, target: target.id, until }
  s.powers.push(power)
  s.fx('grab', owner)
  if (kind === 'eyes') {
    release(s, owner, false)
    owner.hook = undefined
    owner.cooldown = 0
  }
  if (kind === 'freeze') freeze(s, target, power)
  if (kind === 'mob') summon(s, target)
  if (kind === 'robot') power.robot = spawnRobot(s, target)
  if (kind === 'volcano') erupt(s, power, target)
}

function randomOpponent(s: Simulation, owner: Body) {
  const opponents = [...s.players()].filter((p) => p !== owner && p.hp > 0)
  if (opponents.length) return opponents[Math.floor(s.rng() * opponents.length)]
}

export function updatePowers(s: Simulation, dt: number) {
  for (let i = s.drops.length - 1; i >= 0; i--) {
    const drop = s.drops[i]
    // Follow the supporting floor even if the building collapses or the ground gives way.
    let floor = surface(drop.x, drop.z, s.earth, drop.y)
    for (const part of nearby(drop.x, drop.z, 0)) {
      const top = part.y + part.h / 2
      if (top <= drop.y && !s.removed.has(part.id)) floor = Math.max(floor, top)
    }
    for (const box of s.rising.values())
      if (Math.abs(box.x - drop.x) < box.w / 2 && Math.abs(box.z - drop.z) < box.d / 2)
        floor = Math.max(floor, box.y + box.h / 2)
    // A robot can be brought down halfway across the river.
    if (drop.kind === 'eyes') floor = wadingFloor(drop.x, drop.z, s.earth, floor)
    drop.y = floor + 1
    for (const owner of s.players()) {
      if (!owner.hp || restrained(s, owner) || dist(owner, drop) > 1.65) continue
      const target =
        drop.kind === 'eyes'
          ? owner
          : drop.kind === 'volcano'
            ? randomOpponent(s, owner)
            : nearestOpponent(s, owner)
      if (!target) break
      s.drops.splice(i, 1)
      activate(s, drop.kind, owner, target)
      break
    }
  }
  for (const power of s.powers.slice()) if (power.robot) updateRobot(s, power, power.robot, dt)
}
