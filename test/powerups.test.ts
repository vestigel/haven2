import assert from 'node:assert/strict'
import test from 'node:test'
import { powerNotice } from '../src/ui/context.ts'
import { buildingParts, buildings } from '../src/shared/map.ts'
import { dist, position } from '../src/shared/math.ts'
import { alertWitnesses, walk } from '../src/shared/pedestrians.ts'
import { updatePowers } from '../src/shared/powerups.ts'
import { shoot } from '../src/shared/weapons.ts'
import { fireLasers, landingTime, robotScale } from '../src/shared/robot.ts'
import { Simulation } from '../src/shared/simulation.ts'
import {
  BOSS_HP,
  idle,
  JETSTREAM,
  powerOn,
  STEP,
  type PowerKind,
  type SceneState,
} from '../src/shared/state.ts'
import { compatibleLayout, decode, Encoder, layout } from '../src/shared/wire.ts'

test('refresh accepts the pre-power-up city only with matching panel and tower data', () => {
  const previous = layout.replace(/^v3\//, 'v2/')
  assert.ok(compatibleLayout(layout))
  assert.ok(compatibleLayout(previous))
  assert.ok(!compatibleLayout())
  assert.ok(!compatibleLayout(previous.replace(/^v2\/\d+/, 'v2/1')))
  assert.ok(!compatibleLayout(previous.replace(/\/\d+$/, '/99')))
  assert.ok(!compatibleLayout(previous.replace(/^v2/, 'v1')))
})

function arena() {
  const s = new Simulation(1000)
  // Keep the real map and train but isolate contacts from random traffic.
  for (const b of s.bodies.values()) if (b.kind !== 'train') s.bodies.delete(b.id)
  const owner = s.bodies.get(s.join('Collector'))!
  const target = s.bodies.get(s.join('Rival'))!
  Object.assign(owner, { x: 17, y: 0.94, z: 40, grounded: true, immune: 0 })
  Object.assign(target, { x: 0, y: 0.94, z: 40, grounded: true, immune: 0 })
  function collect(kind: PowerKind) {
    s.drops.push({ ...position(owner), kind, until: s.now + 30000 })
    updatePowers(s, STEP)
    const power = powerOn(s, target.id, kind)
    assert.ok(power)
    return power
  }
  const encoder = new Encoder()
  const scene: SceneState = { bodies: new Map(), craters: [], removed: new Map() }
  function sync(full = false) {
    const packet = encoder.snapshot(s, full)
    decode(scene, JSON.parse(JSON.stringify(packet)))
    return packet
  }
  return { s, owner, target, collect, scene, sync }
}

test('each pedestrian rolls once, all five drops are reachable, and lone players leave the token intact', () => {
  const { s, owner, target, scene, sync } = arena()
  s.leave(target.id)
  function kill(roll: number, choice: number) {
    const npc = s.create('npc', owner.x, 0.87, owner.z, 0.68, 1.74, 0.68)
    const rolls = [roll, choice]
    s.rng = () => rolls.shift() ?? 0
    s.hurt(npc, 1, owner.id)
    s.hurt(npc, 1, owner.id)
  }
  kill(0.15, 0)
  assert.equal(s.drops.length, 0)
  for (let i = 0; i < 5; i++) kill(0.14999, (i + 0.5) / 5)
  updatePowers(s, STEP)
  sync(true)
  assert.deepEqual(
    scene.drops?.map((d) => d.kind),
    ['mob', 'freeze', 'night', 'robot', 'winter'],
  )
  assert.equal(sync().drops, undefined)
  s.now += 30000
  s.restore()
  sync()
  assert.deepEqual(scene.drops, [])
})

test('the closest living opponent gets winter, keeps sliding, then regains normal grip', () => {
  const { s, owner, target, collect, scene, sync } = arena()
  const far = s.bodies.get(s.join('Far'))!
  const dead = s.bodies.get(s.join('Dead'))!
  Object.assign(far, { x: -44, z: 12, y: 0.94 })
  Object.assign(dead, position(owner), { hp: 0 })
  sync(true)
  const winter = collect('winter')
  assert.equal(winter.until, s.now + 20000)
  assert.equal(powerNotice(s, owner, winter), 'Black ice → Rival')
  assert.equal(powerNotice(s, target, winter), '')
  assert.equal(powerNotice(s, far, winter), '')
  sync()
  assert.ok(powerOn(scene, target.id, 'winter'))
  assert.ok(!powerOn(scene, owner.id, 'winter') && !powerOn(scene, far.id, 'winter'))
  for (const p of [target, owner]) {
    p.vz = 8
    s.player(p, idle(), STEP)
  }
  assert.ok(target.vz > 7.5 && owner.vz < 4)
  target.immune = 1
  s.step(STEP, s.now + 1000)
  assert.equal(target.hp, 100)
  target.immune = 0
  s.now = winter.until
  s.restore()
  sync()
  assert.ok(!powerOn(scene, target.id, 'winter'))
  assert.equal(target.hp, 5)
  s.player(target, idle(), STEP)
  assert.ok(target.vz < 4)
})

test('black ice takes five HP each second through the final tick and credits the collector', () => {
  const { s, owner, target, collect, sync, scene } = arena()
  const winter = collect('winter')
  sync(true)
  const start = s.now
  s.step(STEP, start + 999)
  assert.equal(target.hp, 100)
  for (let i = 1; i <= 20; i++) {
    s.step(STEP, start + i * 1000)
    sync()
    assert.equal(scene.bodies.get(target.id)?.hp, 100 - 5 * i)
  }
  assert.equal(s.now, winter.until)
  assert.ok(!powerOn(scene, target.id, 'winter'))
  assert.equal(owner.hp, 100)
  assert.equal(owner.kills, 1)
})

test('ice releases a grapple, suppresses controls and starts ten seconds only on landing', () => {
  const { s, target, collect, scene, sync } = arena()
  target.y = 21
  target.grounded = false
  target.grappleFlight = true
  target.hook = { x: 0, y: 40, z: 30, length: 10, kind: 'zipline' }
  target.vx = target.vy = 20
  const ice = collect('freeze')
  sync(true)
  assert.equal(powerOn(scene, target.id, 'freeze')?.until, 0)
  assert.equal(target.hook, undefined)
  const input = { ...idle(), move: 1, fire: true, jump: true, use: true, respawn: true }
  s.input(target.id, input)
  for (let i = 0; i < 90 && !target.grounded; i++) s.step()
  assert.deepEqual(position(target), { x: 0, y: 0.94, z: 40 })
  assert.equal(ice.until, s.now + 10000)
  sync()
  assert.equal(powerOn(scene, target.id, 'freeze')?.until, ice.until)
  s.step(STEP, ice.until - 1)
  assert.deepEqual(position(target), { x: 0, y: 0.94, z: 40 })
  assert.ok(!s.effects.some((e) => e.type === 'shot'))
  s.step(STEP, ice.until)
  assert.ok(target.z < 40)
  assert.ok(!powerOn(s, target.id, 'freeze'))
})

test('freezing a Jetstream driver ignores pre-boarding ground contact until they fall to the street', () => {
  const { s, target, owner } = arena()
  const jet = s.create('car', target.x, 22, target.z, 2, 1.48, 4.45, JETSTREAM)
  target.ride = jet.id
  s.drops.push({ ...position(owner), kind: 'freeze', until: s.now + 30000 })
  s.step()
  const ice = powerOn(s, target.id, 'freeze')!
  assert.equal(target.ride, 0)
  assert.ok(target.y > 20)
  assert.equal(ice.until, 0)
  for (let i = 0; i < 90 && !target.grounded; i++) s.step()
  assert.equal(target.y, 0.94)
  assert.equal(ice.until, s.now + 10000)
})

test('a grounded freeze starts immediately and leaving the room releases the target', () => {
  const { s, owner, target, collect } = arena()
  const ice = collect('freeze')
  assert.equal(ice.until, s.now + 10000)
  s.leave(owner.id)
  s.player(target, { ...idle(), jump: true }, STEP)
  assert.ok(target.vy > 0)
})

test('summoned pedestrians encircle, chase and hit their victim without replenishing the city or drops', () => {
  const { s, target, collect, sync, scene } = arena()
  const mob = collect('mob')
  const crowd = [...s.bodies.values()].filter((b) => b.summonedFor === target.id)
  assert.equal(crowd.length, 18)
  assert.ok(crowd.some((n) => n.x > target.x) && crowd.some((n) => n.x < target.x))
  const start = crowd.map((n) => dist(n, target))
  s.step()
  assert.ok(crowd.some((n, i) => dist(n, target) < start[i]))
  sync(true)
  assert.ok(crowd.every((n) => scene.bodies.get(n.id)?.aggressor === target.id))
  for (let i = 0; i < 80 && target.hp === 100; i++) s.step()
  assert.ok(target.hp < 100)
  s.rng = () => 0
  s.hurt(crowd[0], 100, target.id)
  assert.equal(s.drops.length, 0)
  assert.ok(!s.save().bodies.some((b) => b.summonedFor))
  s.now = mob.until
  s.restore()
  sync()
  assert.ok(crowd.every((n) => !scene.bodies.has(n.id)))
  assert.equal(s.replacements.length, 0)
})

test('night overrides witnesses at every distance and restores normal routes at twenty seconds', () => {
  const { s, owner, target, collect, sync, scene } = arena()
  const near = s.create('npc', 0, 0.87, 39, 0.68, 1.74, 0.68)
  const far = s.create('npc', 0, 0.87, -55, 0.68, 1.74, 0.68)
  near.source = 3
  far.source = 4
  const night = collect('night')
  for (const n of [near, far]) walk(n, STEP, s)
  assert.ok(target.hp < 100)
  alertWitnesses(s, owner)
  sync(true)
  assert.ok(powerOn(scene, target.id, 'night') && !powerOn(scene, owner.id, 'night'))
  for (const n of [near, far]) assert.equal(scene.bodies.get(n.id)?.aggressor, target.id)
  assert.equal(night.until, s.now + 20000)
  s.now = night.until
  s.restore()
  sync()
  assert.equal(near.aggressor, 0)
  assert.equal(far.aggressor, 0)
  assert.equal(far.source, 4)
  assert.equal(near.swing, 0)
  assert.ok(!powerOn(scene, target.id, 'night'))
})

test('a robot brakes to a landing before sweeping, replicates mid-shot and has no expiry', () => {
  const { s, target, collect, scene, sync } = arena()
  const robot = collect('robot')
  const start = s.now
  const b = s.bodies.get(robot.robot!.id)!
  assert.equal(robot.until, 0)
  assert.equal(robotScale, 3)
  assert.equal(b.h, 14.2 * robotScale)
  assert.equal(b.hp, BOSS_HP)
  assert.ok(!s.save().bodies.some((body) => body.kind === 'robot'))
  const sky = b.y
  s.now += landingTime / 2
  updatePowers(s, STEP)
  const halfway = b.y
  assert.ok(halfway < sky && !b.grounded && !robot.robot!.aim)
  s.now = start + landingTime
  updatePowers(s, STEP)
  assert.ok(b.grounded && b.y < halfway && halfway - b.y < sky - halfway)
  assert.equal(b.vy, 0)
  assert.equal(robot.robot!.aim, undefined)
  s.now += 1700
  updatePowers(s, STEP)
  sync(true)
  const first = powerOn(scene, target.id, 'robot')?.robot?.aim
  assert.ok(first && first.y < 0.5)
  s.now = start + landingTime + 2350
  updatePowers(s, STEP)
  const shot = sync()
  const second = powerOn(scene, target.id, 'robot')?.robot?.aim
  assert.ok(second && dist(first, second) > 9)
  assert.ok(target.hp < 100)
  assert.ok(shot.effects.some((e) => e.type === 'blast' && dist(e, second) < 0.01))
  s.now = start + 60_000
  s.restore()
  updatePowers(s, STEP)
  sync()
  assert.equal(powerOn(scene, target.id, 'robot')?.robot?.id, b.id)
  assert.equal(scene.bodies.get(b.id)?.hp, BOSS_HP)
})

test('rifle and rocket impacts damage the robot and killing it leaves the Marshal alone', () => {
  const { s, owner, target, collect, scene, sync } = arena()
  const power = collect('robot')
  const robot = s.bodies.get(power.robot!.id)!
  s.now += landingTime
  updatePowers(s, STEP)
  Object.assign(robot, { x: 0, y: robot.h / 2, z: 23 })
  sync(true)
  shoot(s, target, { ...idle(), weapon: 1 })
  sync()
  assert.equal(scene.bodies.get(robot.id)?.hp, BOSS_HP - 24)
  s.explode({ x: 0, y: 1, z: robot.z + robot.d / 2 }, 8, owner.id)
  assert.ok(robot.hp < BOSS_HP - 24)
  s.hurt(robot, robot.hp, target.id)
  sync()
  assert.ok(!scene.bodies.has(robot.id) && !powerOn(scene, target.id, 'robot'))
  assert.equal(s.bossReturnsAt, 0)
  assert.equal(s.marshalNuke, undefined)
})

test('a lethal sweep switches to another rival, then the collector can also be hit', () => {
  const { s, owner, target, collect, scene, sync } = arena()
  const power = collect('robot')
  const next = s.bodies.get(s.join('Next'))!
  Object.assign(next, { x: 0, y: 0.94, z: 55, immune: 0 })
  target.hp = 1
  s.now += landingTime + 2350
  updatePowers(s, STEP)
  assert.equal(target.hp, 0)
  assert.equal(owner.kills, 1)
  sync(true)
  assert.equal(powerOn(scene, next.id, 'robot')?.robot?.id, power.robot!.id)
  assert.equal(power.robot!.aim, undefined)
  next.hp = 1
  s.now += 2350
  updatePowers(s, STEP)
  assert.equal(next.hp, 0)
  assert.equal(power.target, owner.id)
  assert.equal(powerNotice(s, owner, power), '')
  s.now += 2350
  updatePowers(s, STEP)
  assert.ok(owner.hp < 100)
  s.leave(owner.id)
  assert.ok(!s.bodies.has(power.robot!.id))
})

test('eye beams pierce both sides of a building and explode on a pedestrian beyond it', () => {
  const { s, owner } = arena()
  const npc = s.create('npc', -21, 0.87, -30.5, 0.68, 1.74, 0.68)
  const robot = s.create('robot', -21, 21.3, 110, 13.2, 42.6, 11.4)
  fireLasers(s, robot, { x: -21, y: 0.12, z: -32 }, owner.id)
  for (const side of [0, 2])
    assert.ok(buildingParts[0].some((p) => p.kind === 'wall' && p.side === side && s.removed.has(p.id)))
  assert.equal(npc.hp, 0)
  assert.ok(s.effects.some((e) => e.type === 'blast' && dist(npc, e) < 2))
})

test('cutting a load-bearing face feeds the normal toppling and damage attribution systems', () => {
  const { s, owner } = arena()
  const b = buildings[0]
  for (const x of [-27, -23, -19, -15]) {
    const robot = s.create('robot', x, 21.3, 42, 13.2, 42.6, 11.4)
    fireLasers(s, robot, { x, y: 0.12, z: b.z + b.d / 2 - 2 }, owner.id)
  }
  const panel = buildingParts[0].find((p) => s.toppling.has(p.id))
  assert.ok(panel && s.falling.has(panel.id))
  assert.equal(s.fallOwners.get(panel.id), owner.id)
})
