import { followBomb } from './bombs.ts'
import { inTunnel, onStairs, opening, nearSubway, tunnel } from './subway.ts'
import { collapse, dropPanels, ladderNear } from './structures.ts'
import { walk, routes, pedestrian } from './pedestrians.ts'
import { flyDrone } from './drones.ts'
import { moveTrain } from './train.ts'
import { armedBombs, hold, release, shoot, moveHeld } from './weapons.ts'
import { add, dist, facing, forward, mix, overlap, position, random, type Point } from './math.ts'
import {
  ground,
  surface,
  nearby,
  parts,
  ladders,
  spawn,
  initialDistance,
  westStreets,
  streets,
  avenues,
  type Crater,
  type Part,
} from './map.ts'
import {
  body,
  hitbox,
  idle,
  MOVE_SCALE,
  RESET,
  skinTones,
  STEP,
  type Body,
  type Input,
  type Effect,
  type SceneState,
} from './state.ts'
import { contain, drive, impulse, integrate, velocity } from './physics.ts'

const placements = [
  [5.45, 7.3, 0, -0.22],
  [-6, 1, 1, Math.PI],
  [-6, -10, 2, Math.PI],
  [6, -34, 4, 0],
  [-11, 36, 5, Math.PI / 2],
  [6, 49, 3, 0],
  [-59, -12, 6, 0],
  [-47, 3, 4, 0],
  [-47, 8.5, 2, 0],
  [-47, 14, 0, 0],
  [-100, 8, 1, Math.PI],
  [-153, 8, 2, 0],
  [-112, -60, 0, 0],
  [-59, -54, 1, 0],
  [-153, 67, 6, 0],
  [-85, 93, 5, Math.PI / 2],
  [6, 73, 2, 0],
  [-25, -31, 3, -Math.PI / 2],
  [-125, 26, 4, Math.PI / 2],
  [-6, -77, 6, Math.PI],
]
export type Save = {
  version: number
  bodies: Body[]
  removed: [number, number][]
  craters: Crater[]
  seq: number
  distance: number
  stationUntil?: number
  derailed: number
}
export class Simulation implements SceneState {
  bodies = new Map<number, Body>()
  removed = new Map<number, number>()
  falling = new Map<number, number>()
  landing = new Map<number, number>()
  damaged = new Set<number>()
  craters: Crater[] = []
  effects: Effect[] = []
  inputs = new Map<number, Input>()
  queuedFire = new Set<number>()
  rng = random(1003)
  now: number
  seq = 0
  distance = initialDistance
  stationUntil = 0
  derailed = 0
  train: Body[] = []
  constructor(now = Date.now(), save?: Save) {
    this.now = now
    if (save?.version === 1 || save?.version === 2) {
      this.seq = save.seq
      // The old loop had a different origin, so resume legacy trains on Ocean Drive.
      this.distance = save.version === 1 ? initialDistance : save.distance
      this.stationUntil = save.stationUntil ?? 0
      this.derailed = save.derailed
      this.removed = new Map(save.removed)
      this.craters = save.craters
      let count = 0
      for (const b of save.bodies) {
        if (b.kind === 'drone' || b.kind === 'bomb') continue
        // Recheck contact on load. Older rooms can have parked cars or
        // pedestrians below the new elevation of a field.
        b.grounded = false
        // Older rooms had free-roaming NPCs with no route. Upgrade them in place.
        // Clear old spawn positions that overlap the shop ladder and a palm.
        if (b.kind === 'pad' && b.x === 16 && b.z === 98) b.x = 20
        if (b.kind === 'pad' && b.x === -96 && b.z === 18) b.x = -94
        b.ladder = 0
        b.target ??= 0
        if (b.kind === 'npc') {
          if (b.hp > 0 && !routes[b.source] && routes[count]) Object.assign(b, pedestrian(b.id, count))
          count++
        }
        this.bodies.set(b.id, b)
        if (b.kind === 'train') this.train.push(b)
      }
      if (save.version === 1) this.westCars()
      this.populate(count)
      this.restore()
      for (const id of this.removed.keys()) if (parts[id]?.building >= 0) this.damaged.add(parts[id].building)
      this.resolveSupport()
      return
    }
    for (const [x, z, c, yaw] of placements) {
      const b = this.create('car', x, 0.74, z, 2, 1.48, 4.45, c)
      b.yaw = yaw
    }
    for (const [x, z] of [
      [13, -6],
      [-9, 14],
      [19, 12],
      [-40, 41],
      [-19, -36],
      [-94, 18],
      [20, 98],
      [-149, -13],
      [-118, 113],
    ]) {
      this.create('pad', x, ground(x, z) + 0.21, z, 2.8, 0.42, 2.8)
    }
    for (let i = 0; i < 9; i++) {
      const x = -150 + this.rng() * 164,
        z = -110 + this.rng() * 220
      if (nearby(x, z, 2).size === 0) this.create('pad', x, ground(x, z) + 0.21, z, 2.8, 0.42, 2.8)
    }
    this.westCars()
    this.populate(0)
    for (let i = 0; i < 5; i++) this.train.push(this.create('train', 0, 2, 0, 3.65, 4, 11.8, i))
    moveTrain(this, 0)
  }
  westCars() {
    for (const x of westStreets) {
      for (const [side, z, style] of [
        [1, -64, 3],
        [-1, -7, 5],
        [1, 18, 1],
        [-1, 50, 0],
        [1, 71, 4],
      ]) {
        const car = this.create('car', x + side * 6, 0.74, z, 2, 1.48, 4.45, style)
        car.yaw = side > 0 ? 0 : Math.PI
      }
    }
  }
  populate(start: number) {
    for (let i = start; i < routes.length; i++) {
      const n = pedestrian(++this.seq, i)
      this.bodies.set(n.id, n)
    }
  }
  save(): Save {
    return {
      version: 2,
      seq: this.seq,
      distance: this.distance,
      stationUntil: this.stationUntil,
      derailed: this.derailed,
      removed: [...this.removed],
      craters: this.craters,
      bodies: [...this.bodies.values()]
        .filter((b) => b.kind !== 'player' && b.kind !== 'drone' && b.kind !== 'bomb')
        .map((b) => ({ ...b, holder: 0, ride: 0, owner: 0 })),
    }
  }
  create(kind: Body['kind'], x: number, y: number, z: number, w: number, h: number, d: number, style = 0) {
    const b = body(++this.seq, kind, x, y, z, w, h, d, style)
    this.bodies.set(b.id, b)
    return b
  }
  join(name: string, tone = -1) {
    const i = this.inputs.size,
      p = this.create(
        'player',
        spawn.x - (i % 4) * 1.5,
        spawn.y,
        spawn.z + Math.floor(i / 4) * 2,
        0.72,
        1.88,
        0.72,
        Number.isInteger(tone) && tone >= 0 && tone < skinTones.length ? tone : this.seq % skinTones.length,
      )
    p.name = name
    p.immune = 3
    this.inputs.set(p.id, idle())
    return p.id
  }
  leave(id: number) {
    const p = this.bodies.get(id)
    if (p) release(this, p, false)
    this.bodies.delete(id)
    this.inputs.delete(id)
    this.clearBombs(id, false)
    for (const b of this.bodies.values())
      if (b.kind === 'drone' && (b.owner === id || b.target === id)) this.bodies.delete(b.id)
    this.queuedFire.delete(id)
  }
  input(id: number, i: Input) {
    const old = this.inputs.get(id)
    if (!old) return
    if (i.fire && !old.fire) this.queuedFire.add(id)
    for (const k of ['jump', 'use', 'drop', 'respawn', 'detonate'] as const) i[k] ||= old[k]
    this.inputs.set(id, i)
  }
  clearBombs(owner: number, detonate: boolean) {
    const bombs = armedBombs(this, owner)
    // Remove the whole group before applying any blast impulses.
    for (const b of bombs) {
      const holder = this.bodies.get(b.holder)
      if (holder) holder.held = 0
      this.bodies.delete(b.id)
    }
    if (detonate)
      for (const b of bombs) {
        followBomb(b, this)
        this.explode(b, 8, owner)
      }
  }
  fx(type: Effect['type'], p: Point, scale = 1, from?: Point, sound?: Effect['sound']) {
    this.effects.push({ type, sound, ...position(p), scale, from: from && position(from) })
  }
  resolveSupport() {
    for (const id of this.damaged) collapse(this, id)
    this.damaged.clear()
  }
  breakPart(p: Part, cause: 'blast' | 'train' | 'grab' | 'impact' | 'bullet') {
    if (this.removed.has(p.id) || (p.building >= 0 && (cause === 'bullet' || cause === 'impact')))
      return false
    if (p.building >= 0) this.damaged.add(p.building)
    this.removed.set(p.id, this.now + RESET)
    if (cause !== 'grab') this.fx('debris', p, p.kind === 'wall' ? 2 : 1)
    return true
  }
  hurt(b: Body, amount: number, owner: number, cause: 'train' | 'blast' | 'normal' = 'normal') {
    const force = cause === 'train'
    if (b.kind === 'block' && parts[b.source]?.building >= 0) {
      if (cause === 'normal') return
      amount = b.hp
    }
    if (b.kind === 'bomb') return
    if (
      b.kind === 'train' ||
      b.hp <= 0 ||
      b.kind === 'pad' ||
      (b.kind === 'player' && (owner === b.id || (!force && b.immune > 0)))
    )
      return
    if (amount <= 0) return
    b.hp = b.kind === 'npc' ? 0 : b.hp - amount
    if (b.hp > 0) return
    b.hp = 0
    if (b.holder) {
      const p = this.bodies.get(b.holder)
      if (p) release(this, p, false)
    }
    if (b.kind === 'player') {
      release(this, b, false)
      b.ride = b.ladder = 0
      b.until = this.now + 2600
      return
    }
    if (b.kind === 'npc') {
      b.until = 0
      b.stun = 0
      return
    }
    if (b.kind === 'car') {
      b.until = this.now + RESET
      b.tires = 15
      for (const p of this.players())
        if (p.ride === b.id) {
          p.ride = 0
          p.y += 1.5
          impulse(p, b.yaw + Math.PI / 2, 7, 7)
        }
      this.explode(b, 9, owner)
      return
    }
    this.bodies.delete(b.id)
    if (b.kind === 'drone' || b.kind === 'rocket') this.explode(b, b.kind === 'drone' ? 6 : 8, owner)
    else this.fx('debris', b)
  }
  explode(at: Point, radius: number, owner: number) {
    this.fx('blast', at, radius)
    const below = (at.y < tunnel.ceiling && inTunnel(at.x, at.z)) || opening(at.x, at.z)
    const floor = ground(at.x, at.z, this.craters)
    if (!below && at.y - floor < radius * 0.6 && radius >= 7) {
      this.craters.push({ ...position(at), radius: radius * 0.62, until: this.now + RESET })
      if (this.craters.length > 48) this.craters.shift()
    }
    for (const p of nearby(at.x, at.z, radius)) if (dist(at, p) < radius * 0.91) this.breakPart(p, 'blast')
    this.resolveSupport()
    for (const b of [...this.bodies.values()]) {
      if (b.kind === 'train' || b === at || !this.bodies.has(b.id) || (b.holder && b.kind !== 'block'))
        continue
      if (b.kind === 'bomb' && followBomb(b, this)) continue
      const d = dist(at, b)
      if (d >= radius) continue
      const power = 1 - d / radius
      impulse(b, facing(at, b), power * 19, power * 12)
      if (b.hp <= 0) continue
      const amount = (b.kind === 'car' ? 285 : 145) * power
      this.hurt(b, amount, owner, 'blast')
    }
  }
  *players() {
    for (const id of this.inputs.keys()) {
      const p = this.bodies.get(id)
      if (p) yield p
    }
  }
  restore() {
    for (const [id, time] of this.removed) if (time <= this.now) this.removed.delete(id)
    if (this.craters.some((c) => c.until <= this.now))
      this.craters = this.craters.filter((c) => c.until > this.now)
    for (const b of this.bodies.values()) {
      if (b.kind === 'block' && b.until <= this.now) {
        if (b.holder) {
          const p = this.bodies.get(b.holder)
          if (p) release(this, p, false)
        }
        this.bodies.delete(b.id)
      }
      if (b.hp > 0 || b.until > this.now) continue
      if (b.kind === 'player')
        Object.assign(b, body(b.id, 'player', spawn.x, spawn.y, spawn.z, 0.72, 1.88, 0.72, b.style), {
          name: b.name,
          immune: 5,
          weapon: b.weapon,
        })
      if (b.kind === 'car') {
        if (b.holder) {
          const holder = this.bodies.get(b.holder)
          if (holder) release(this, holder, false)
        }
        for (let i = 0; i < 50; i++) {
          const x = streets[Math.floor(this.rng() * streets.length)] + (i % 2 ? 6 : -6),
            z = this.rng() * 171 - 84
          if (
            Math.abs(z + 46) < 5 ||
            avenues.some((a) => Math.abs(a - z) < 9) ||
            [...this.bodies.values()].some((v) => dist(v, { x, y: 1, z }) < 6)
          )
            continue
          Object.assign(b, body(b.id, 'car', x, 0.74, z, 2, 1.48, 4.45, b.style), {
            yaw: i % 2 ? 0 : Math.PI,
          })
          break
        }
      }
    }
  }
  interact(p: Body) {
    if (p.held) {
      release(this, p, false)
      return
    }
    if (p.ride) {
      const b = this.bodies.get(p.ride)!
      Object.assign(p, add(p, forward(b.yaw + Math.PI / 2), b.w / 2 + 1))
      p.ride = 0
      p.vy = 3
      return
    }
    const ladder = ladderNear(this, p)
    if (ladder) {
      p.ladder = ladder
      return
    }
    const b = usable(this, p)
    if (b?.kind === 'pad') {
      hold(this, p, b)
      return
    }
    if (b) p.ride = b.id
  }
  player(p: Body, i: Input, dt: number) {
    if (i.detonate) {
      i.detonate = false
      if (p.hp > 0) this.clearBombs(p.id, true)
    }
    if (p.hp <= 0) return
    p.immune -= dt
    p.cooldown -= dt
    p.weapon = i.weapon
    p.yaw = i.yaw
    p.pitch = i.pitch
    if (i.respawn) {
      release(this, p, false)
      p.ride = p.ladder = 0
      Object.assign(p, spawn, { vx: 0, vy: 0, vz: 0, hp: 100, immune: 3 })
    }
    if (p.ladder && (i.use || i.jump)) {
      p.ladder = 0
      p.vx = 3
      p.vy = i.jump ? 6 : 0
      i.use = i.jump = false
    }
    if (i.use) this.interact(p)
    if (p.ladder) {
      const l = ladders[p.ladder - 1]
      if (l.anchors.some((id) => this.removed.has(id))) p.ladder = 0
      else {
        const feet = p.y - p.h / 2 + i.move * dt * 4.8
        p.x = l.x
        p.z = l.z
        p.vx = p.vz = 0
        p.vy = i.move * 4.8
        p.y = feet + p.h / 2
        p.grounded = false
        if ((feet >= l.top && i.move > 0) || (feet <= ground(l.x, l.z, this.craters) && i.move < 0)) {
          p.x += i.move > 0 ? -1.45 : 0.7
          p.y = (i.move > 0 ? l.top : ground(p.x, p.z, this.craters)) + p.h / 2
          p.ladder = 0
          p.vy = 0
        }
        this.queuedFire.delete(p.id)
        i.use = i.jump = i.drop = i.respawn = false
        return
      }
    }
    if (i.drop) release(this, p, false)
    const ride = this.bodies.get(p.ride)
    if (ride) {
      if (ride.kind === 'car') {
        drive(ride, i.move, i.strafe, i.brake || i.jump, dt)
        ride.owner = p.id
      }
      p.x = ride.x
      p.z = ride.z
      p.y = ride.y + ride.h / 2 + (ride.kind === 'car' ? -0.35 : p.h / 2)
      p.vx = ride.vx
      p.vy = ride.vy
      p.vz = ride.vz
      if (ride.kind === 'train' && i.jump) {
        p.ride = 0
        p.vy = 10
        impulse(p, i.yaw, 7, 10)
      }
    } else {
      const dir = forward(i.yaw),
        spd = (MOVE_SCALE * (i.sprint ? 11 : 7)) / Math.max(1, Math.hypot(i.move, i.strafe))
      const grip = p.grounded ? 0.48 : 0.075
      p.vx = mix(p.vx, (dir.x * i.move - dir.z * i.strafe) * spd, grip)
      p.vz = mix(p.vz, (dir.z * i.move + dir.x * i.strafe) * spd, grip)
      if (i.jump && p.grounded) p.vy = 8.8
      if (integrate(p, this, dt, () => false)) this.fx('bounce', p)
    }
    const fired = this.queuedFire.delete(p.id)
    if ((fired || (i.fire && p.weapon !== 5)) && p.cooldown <= 0) shoot(this, p, i)
    const held = this.bodies.get(p.held)
    if (held) moveHeld(this, held, p, i)
    i.use = i.jump = i.drop = i.respawn = false
  }
  step(dt = STEP, now = this.now + dt * 1000) {
    this.now = now
    this.restore()
    moveTrain(this, dt)
    this.resolveSupport()
    dropPanels(this, dt)
    for (const p of this.players()) this.player(p, this.inputs.get(p.id)!, dt)
    this.resolveSupport()
    const cars: Body[] = []
    for (const b of this.bodies.values()) {
      if (b.holder || b.kind === 'train' || b.kind === 'player') continue
      if (b.kind === 'bomb') continue
      if (b.kind === 'drone') {
        flyDrone(this, b, dt)
        continue
      }
      if (b.kind === 'rocket') {
        const slices = Math.max(1, Math.ceil((Math.hypot(b.vx, b.vy, b.vz) * dt) / 0.25))
        for (let slice = 0; slice < slices; slice++) {
          b.x += (b.vx * dt) / slices
          b.y += (b.vy * dt) / slices
          b.z += (b.vz * dt) / slices
          if (
            b.until < now ||
            b.y - b.h / 2 <= surface(b.x, b.z, this.craters, b.y) ||
            nearSubway(b.x, b.z, 1).some((wall) => overlap(b, wall)) ||
            [...nearby(b.x, b.z, 1)].some((p) => !this.removed.has(p.id) && overlap(b, p)) ||
            [...this.bodies.values()].some(
              (v) =>
                v.id !== b.owner &&
                v !== b &&
                v.id !== this.bodies.get(b.owner)?.ride &&
                overlap(b, hitbox(v)),
            )
          ) {
            this.hurt(b, 999, b.owner)
            break
          }
        }
        continue
      }
      if (b.kind === 'car') {
        cars.push(b)
        if (![...this.players()].some((p) => p.ride === b.id)) drive(b, 0, 0, false, dt)
      }
      if (b.kind === 'npc') walk(b, dt)
      if ((b.kind === 'block' || b.kind === 'npc') && b.owner && velocity(b) > 9) {
        for (const v of this.bodies.values()) {
          if (
            v.id === b.owner ||
            v === b ||
            v.ride ||
            v.holder ||
            !v.hp ||
            !['car', 'npc', 'player'].includes(v.kind)
          )
            continue
          if (!overlap(hitbox(v), b)) continue
          const speed = velocity(b)
          if (b.kind === 'npc') this.hurt(b, speed, b.owner)
          this.hurt(v, speed * 3, b.owner)
          impulse(v, Math.atan2(b.vx, -b.vz), speed * 0.58, 6)
          b.vx *= -0.23
          b.vz *= -0.23
          this.fx('hit', v)
          break
        }
      }
      if (b.grounded && velocity(b) < 0.01 && !b.vy && !this.craters.length && b.kind !== 'npc' && b.y < 1)
        continue
      const hardLanding = b.kind === 'npc' && b.hp > 0 && !!b.owner && (b.vy < -8 || velocity(b) > 9)
      if (
        integrate(b, this, dt, (id, speed) => {
          if (b.kind === 'npc' && speed > 9) this.hurt(b, speed, b.owner)
          if (speed > 9 && (b.kind === 'car' || b.kind === 'block')) {
            if (b.kind === 'car') {
              this.fx('crash', b, 1, undefined, speed > 18 ? 'crash_heavy' : undefined)
              this.hurt(b, speed * 1.55, b.owner)
            }
            if (speed > 13 && id >= 0 && this.breakPart(parts[id], 'impact')) {
              b.vx *= 0.81
              b.vz *= 0.81
              return true
            }
          }
          return false
        })
      )
        this.fx('bounce', b)
      if (hardLanding && b.grounded) this.hurt(b, 100, b.owner)
    }
    for (const a of cars)
      for (const b of this.bodies.values()) {
        if (
          a.holder ||
          b.holder ||
          b.ride ||
          a === b ||
          Math.abs(a.x - b.x) > 6 ||
          !['car', 'npc', 'player'].includes(b.kind) ||
          (b.kind === 'car' && b.id < a.id)
        )
          continue
        const shape = hitbox(a),
          other = hitbox(b)
        if (!overlap(shape, other)) continue
        if (b.kind !== 'car' && b.y > a.y + a.h * 0.5 + 0.43 && b.vy <= 0) {
          b.y = a.y + a.h * 0.5 + b.h * 0.5
          b.grounded = true
          b.vy = 0
          continue
        }
        const yaw = facing(a, b),
          nx = Math.sin(yaw),
          nz = -Math.cos(yaw)
        const speed = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz
        const mass = b.kind === 'car' ? 1 : 0.065
        const j = (Math.max(speed, 0) * 1.43) / (1 + mass)
        b.vx += nx * j
        b.vz += nz * j
        a.vx -= nx * j * mass
        a.vz -= nz * j * mass
        b.x += nx * 0.2
        b.z += nz * 0.2
        a.x -= nx * 0.2 * mass
        a.z -= nz * 0.2 * mass
        if (speed > 6) {
          this.hurt(b, speed * (mass === 1 ? 2.4 : 6), a.owner)
          if (mass === 1) {
            this.fx('crash', a, 1, undefined, speed > 18 ? 'crash_heavy' : undefined)
            a.spin += Math.sin(yaw - a.yaw) * speed * 0.22
            b.spin -= Math.sin(yaw - b.yaw) * speed * 0.22
            this.hurt(a, speed * 2.4, b.owner)
          } else b.vy = speed * 0.47
        }
      }
    // Resolve mounts after all hosts have moved, even for a later-joining player.
    for (const b of this.bodies.values()) {
      if (b.kind === 'bomb' && !b.holder && integrate(b, this, dt, () => false)) this.fx('bounce', b)
    }
    // Contacts, train pushes, dismounts and gravity-gun targets can all bypass integration.
    for (const b of this.bodies.values()) contain(b)
  }
}
export function usable(s: SceneState, p: Body) {
  let nearest: Body | undefined,
    best = 6.4
  for (const b of s.bodies.values()) {
    if (b.hp <= 0 || b.holder || !['pad', 'car', 'train'].includes(b.kind)) continue
    // Keep the street and the platform separate even directly above a carriage.
    if (b.kind === 'train' && (Math.abs(p.y - b.y) > 6 || onStairs(p.x, p.z))) continue
    const d = dist(p, b) - (b.kind === 'train' ? 5 : 0)
    if (d < best && !(b.kind === 'car' && [...s.bodies.values()].some((v) => v.ride === b.id))) {
      best = d
      nearest = b
    }
  }
  return nearest
}
