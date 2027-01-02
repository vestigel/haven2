import { Earth } from '../src/shared/earth.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { strikeTime } from '../src/shared/fall.ts'
import { buildingParts, buildings, storey } from '../src/shared/map.ts'
import { dist, position } from '../src/shared/math.ts'
import { activeNet, flyNet, netTarget, netTurnRate } from '../src/shared/net.ts'
import { Simulation } from '../src/shared/simulation.ts'
import { idle, isNetRocket, JETSTREAM, NET_MISSILE, STEP, type SceneState } from '../src/shared/state.ts'
import { shoot } from '../src/shared/weapons.ts'
import { decode, Encoder } from '../src/shared/wire.ts'

const fire = () => ({ ...idle(), weapon: NET_MISSILE, fire: true })

function arena() {
  const s = new Simulation(1000)
  for (const b of s.bodies.values()) if (b.kind !== 'train') s.bodies.delete(b.id)
  const owner = s.bodies.get(s.join('Shooter'))!
  const target = s.bodies.get(s.join('Target'))!
  Object.assign(owner, { x: 17, y: 0.94, z: 40, grounded: true })
  Object.assign(target, { x: 0, y: 24, z: 40, grounded: false, immune: 0 })
  const encoder = new Encoder()
  const scene: SceneState = { bodies: new Map(), earth: new Earth(), removed: new Map() }
  function sync() {
    decode(scene, JSON.parse(JSON.stringify(encoder.snapshot(s, !scene.bodies.size))))
    return scene.bodies.get(target.id)!
  }
  return { s, owner, target, scene, sync }
}

test('ordinary airtime must exceed half a second continuously on both server and HUD', () => {
  const { s, owner, target, scene, sync } = arena()
  for (let tick = 0; tick < 15; tick++) s.step()
  sync()
  assert.equal(netTarget(scene, owner, fire()), undefined)
  shoot(s, owner, fire())
  assert.equal(activeNet(s, owner.id), undefined)
  s.step()
  sync()
  assert.equal(netTarget(scene, owner, fire())?.id, target.id)
  shoot(s, owner, fire())
  const missile = activeNet(s, owner.id)!
  assert.equal(missile.target, target.id)
  assert.equal(s.save().bodies.some(isNetRocket), false)
  sync()
  assert.equal(activeNet(scene, owner.id)?.target, target.id)
  target.y = target.h / 2
  s.step()
  assert.equal(target.airTime, 0)
  assert.equal(target.netUntil, undefined)
  assert.equal(activeNet(s, owner.id), undefined)
  assert.ok(!s.effects.some((e) => e.type === 'blast'))
  target.y = 24
  s.step()
  assert.equal(netTarget(s, owner, fire()), undefined)
})

test('the net leaves the shoulder along the firing yaw before banking toward a target behind', () => {
  const { s, owner, target } = arena()
  owner.y = 85
  Object.assign(target, { y: 95, airTime: 1 })
  shoot(s, owner, { ...fire(), yaw: Math.PI / 2 })
  const missile = activeNet(s, owner.id)!
  assert.ok(missile.x > owner.x)
  const start = position(missile)
  for (let tick = 0; tick < 6; tick++) flyNet(s, missile, STEP)
  assert.ok(missile.x > start.x + 2)
  assert.equal(missile.z, start.z)
  for (let tick = 0; tick < 24; tick++) flyNet(s, missile, STEP)
  assert.ok(missile.vx < 0)
})

test('a nearby target sees a real launch, turn and chase before the net opens on contact', () => {
  const { s, owner, target, scene, sync } = arena()
  Object.assign(owner, { x: 0, y: 85 })
  Object.assign(target, { x: 14, y: 88, airTime: 1 })
  shoot(s, owner, fire())
  const rocket = activeNet(s, owner.id)!
  const start = position(rocket)
  assert.ok(start.z < owner.z)
  for (let tick = 0; tick < 36; tick++) {
    flyNet(s, rocket, STEP)
    assert.equal(sync().netUntil, undefined)
    assert.equal(activeNet(scene, owner.id)?.target, target.id)
    if (tick === 5) {
      assert.ok(rocket.z < start.z - 2)
      assert.ok(rocket.y > start.y && rocket.y < start.y + 1)
      assert.equal(rocket.x, start.x)
    }
  }
  assert.ok(rocket.vx > 0 && rocket.x < target.x)
  target.vz = 13
  for (let tick = 0; tick < 60 && s.bodies.has(rocket.id); tick++) {
    target.z += target.vz * STEP
    const before = dist(rocket, target)
    flyNet(s, rocket, STEP)
    if (s.bodies.has(rocket.id)) {
      assert.ok(rocket.vz > 0 && dist(rocket, target) < before)
      assert.equal(target.netUntil, undefined)
    } else assert.ok(before <= Math.hypot(rocket.vx, rocket.vy, rocket.vz) * STEP + 0.8)
  }
  assert.equal(sync().netUntil, 0)
  assert.equal(activeNet(scene, owner.id), undefined)
})

test('a forward launch banks over a solid building and catches a grapple without cutting momentum', () => {
  const { s, owner, target } = arena()
  const b = buildings[0]
  Object.assign(owner, { x: b.x + b.w / 2 + 5, y: b.base + 1, z: b.z })
  Object.assign(target, { x: b.x - b.w / 2 - 5, y: b.base + 6, z: b.z, vx: 8, vy: 5, vz: -4 })
  target.grappleFlight = true
  target.hook = { kind: 'edge', ...position(target), part: 0, length: 5 }
  shoot(s, owner, fire())
  const missile = activeNet(s, owner.id)!
  const roof = b.base + b.floors * storey + 0.34
  let cleared = false
  for (let tick = 0; tick < 120 && s.bodies.has(missile.id); tick++) {
    const before = { ...missile }
    flyNet(s, missile, STEP)
    if (!tick) assert.ok(missile.z < before.z && missile.vy > 0)
    if (Math.abs(missile.x - b.x) < b.w / 2 && missile.y > roof) cleared = true
    for (const panel of buildingParts[0]) assert.ok(strikeTime(before, missile, panel) > 1)
  }
  assert.ok(cleared)
  assert.equal(target.hook, undefined)
  assert.equal(target.grappleFlight, false)
  assert.equal(target.netUntil, 0)
  assert.deepEqual([target.vx, target.vy, target.vz], [8, 5, -4])
  assert.equal(target.hp, 100)
  assert.equal(s.removed.size, 0)
})

test('the net keeps zipline velocity, locks on landing for ten seconds and replicates release', () => {
  const { s, owner, target, scene, sync } = arena()
  target.hook = { kind: 'zipline', x: 0, y: 30, z: 20, length: 21 }
  target.grappleFlight = true
  target.vy = 4
  target.vz = -8
  shoot(s, owner, fire())
  const missile = activeNet(s, owner.id)!
  Object.assign(missile, position(target), { cooldown: 0 })
  flyNet(s, missile, STEP)
  assert.equal(target.vy, 4)
  assert.equal(target.hook, undefined)
  assert.equal(sync().netUntil, 0)
  assert.equal(netTarget(scene, owner, fire()), undefined)
  const controls = { ...idle(), move: 1, jump: true, use: true, respawn: true, fire: true }
  s.input(target.id, controls)
  s.step()
  assert.equal(target.vz, -8)
  assert.ok(target.y > 24 && target.z < 40)
  for (let tick = 0; tick < 120 && !target.grounded; tick++) s.step()
  const until = s.now + 10_000
  assert.equal(target.netUntil, until)
  assert.deepEqual([target.vx, target.vy, target.vz], [0, 0, 0])
  assert.equal(sync().netUntil, until)
  const landed = position(target)
  s.step(STEP, until - 1)
  assert.deepEqual(position(target), landed)
  assert.ok(!s.effects.some((e) => e.type === 'shot'))
  s.step(STEP, until)
  assert.equal(sync().netUntil, undefined)
  assert.ok(target.z < landed.z)
})

test('a missile overtakes a flying Jetstream and nets only the driver at the current vehicle velocity', () => {
  const { s, owner, target } = arena()
  const jet = s.create('car', 0, 50, 40, 2, 1.48, 4.45, JETSTREAM)
  target.ride = jet.id
  target.grounded = jet.grounded = true
  assert.equal(netTarget(s, owner, fire()), undefined)
  jet.grounded = false
  jet.vz = -68
  s.input(target.id, { ...idle(), brake: true })
  s.input(owner.id, fire())
  s.step()
  const missile = activeNet(s, owner.id)!
  assert.ok(missile.vz < 0)
  assert.ok(Math.hypot(missile.vx, missile.vy, missile.vz) > Math.hypot(jet.vx, jet.vy, jet.vz))
  for (let tick = 0; tick < 90 && s.bodies.has(missile.id); tick++) s.step()
  assert.equal(target.ride, 0)
  assert.equal(target.netUntil, 0)
  assert.equal(jet.netUntil, undefined)
  assert.deepEqual([target.vx, target.vy, target.vz], [jet.vx, jet.vy, jet.vz])
  assert.equal(target.hp, 100)
  s.hurt(target, 100, owner.id)
  assert.equal(target.netUntil, undefined)
})

test('reselecting cycles through airborne opponents and an existing missile never switches targets', () => {
  const { s, owner, target } = arena()
  const other = s.bodies.get(s.join('Second'))!
  Object.assign(other, { x: owner.x, y: 10, z: owner.z - 20, airTime: 1 })
  target.airTime = 1
  const west = { ...fire(), yaw: -Math.PI / 2 }
  assert.equal(netTarget(s, owner, west), other)
  const next = netTarget(s, owner, west, true)!
  assert.equal(next, target)
  west.targetId = next.id
  assert.equal(netTarget(s, owner, west), target)
  assert.equal(netTarget(s, owner, west, true), other)
  target.grounded = true
  assert.equal(netTarget(s, owner, west), other)
  target.grounded = false
  shoot(s, owner, fire())
  const missile = activeNet(s, owner.id)!
  assert.equal(missile.target, other.id)
  shoot(s, owner, west)
  assert.equal([...s.bodies.values()].filter(isNetRocket).length, 1)
  assert.equal(s.stats.get(owner.id)?.launcherShots, 1)
  s.leave(other.id)
  assert.equal(activeNet(s, owner.id), undefined)
  shoot(s, owner, west)
  assert.equal(activeNet(s, owner.id)?.target, target.id)
  s.leave(owner.id)
  assert.equal(activeNet(s, owner.id), undefined)
})

test('a dodged net cannot snap around or catch a target behind it, even on a vertical reversal', () => {
  for (const dt of [STEP, STEP / 2]) {
    const { s, owner, target } = arena()
    Object.assign(target, { x: 0, y: 100, z: 40, airTime: 1 })
    shoot(s, owner, fire())
    const b = activeNet(s, owner.id)!
    Object.assign(b, { x: 0, y: 101, z: 40, vy: 76, cooldown: 0 })
    for (let i = 0; i < 12; i++) {
      const { vx, vy, vz } = b
      flyNet(s, b, dt)
      const dot =
        (vx * b.vx + vy * b.vy + vz * b.vz) / (Math.hypot(vx, vy, vz) * Math.hypot(b.vx, b.vy, b.vz))
      assert.ok(dot >= Math.cos(netTurnRate * dt) - 1e-10)
      assert.equal(target.netUntil, undefined)
      assert.ok(s.bodies.has(b.id))
    }
  }
})
