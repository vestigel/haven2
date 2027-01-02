import { Earth, EARTH_RISE_MS, EARTH_LIFT_MS } from '../src/shared/earth.ts'
import {
  BASE,
  ballPosition,
  inFlow,
  profile,
  streamAngle,
  streamReach,
  volcanoShake,
} from '../src/shared/volcano.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { powerNotice } from '../src/ui/context.ts'
import { bounds, buildingParts, buildings, ground, mapDepth, mapWidth } from '../src/shared/map.ts'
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
    s.drops.push({ ...position(owner), until: s.now + 60_000, kind })
    updatePowers(s, STEP)
    const power = powerOn(s, target.id, kind)
    assert.ok(power)
    return power
  }
  const encoder = new Encoder()
  const scene: SceneState = { bodies: new Map(), earth: new Earth(), removed: new Map() }
  function sync(full = false) {
    const packet = encoder.snapshot(s, full)
    decode(scene, JSON.parse(JSON.stringify(packet)))
    return packet
  }
  return { s, owner, target, collect, scene, sync }
}

test('each pedestrian rolls once, all six drops are reachable, and lone players leave the token intact', () => {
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
  for (let i = 0; i < 6; i++) kill(0.14999, (i + 0.5) / 6)
  updatePowers(s, STEP)
  sync(true)
  assert.deepEqual(
    scene.drops?.map((d) => d.kind),
    ['mob', 'freeze', 'night', 'robot', 'winter', 'volcano'],
  )
  assert.equal(sync().drops, undefined)
  s.now += 30000
  s.restore()
  sync()
  assert.equal(scene.drops?.length, 6)
  for (let i = 0; i < 24; i++) kill(0, 0)
  assert.equal(s.drops.length, 30)
  const saved = s.save()
  const reload = new Simulation(s.now + 29_999, saved)
  assert.deepEqual(reload.drops, s.drops)
  s.now += 30_000
  s.restore()
  assert.equal(sync().drops?.length, 24)
  assert.equal(new Simulation(s.now + 30_000, saved).drops.length, 0)
  s.now += 30_000
  s.restore()
  assert.deepEqual(sync().drops, [])
  assert.equal(sync().drops, undefined)
})

test('Volcano chooses a random living rival and crushes the original footprint while rising', () => {
  const { s, owner, target, scene, sync } = arena()
  const far = s.bodies.get(s.join('Far'))!
  const dead = s.bodies.get(s.join('Dead'))!
  const { x, z } = buildings[0]
  Object.assign(far, { x, z, y: 0.94 })
  Object.assign(dead, { hp: 0, until: s.now + 30_000 })
  Object.assign(owner, { x: -106, z: 40 })
  Object.assign(target, { x: -100, z: 40 })
  s.rng = () => 0.99
  s.drops.push({ ...position(owner), kind: 'volcano', until: s.now + 60_000 })
  updatePowers(s, STEP)
  const power = powerOn(s, far.id, 'volcano')!
  assert.equal(powerNotice(s, owner, power), 'Volcano → Far')
  assert.equal(power.until, s.now + 60_000)
  sync(true)
  const [v] = scene.earth.volcanoes
  assert.ok(volcanoShake(v, far.id, s.now) > 0)
  assert.equal(volcanoShake(v, owner.id, s.now), 0)
  assert.equal(volcanoShake(v, target.id, s.now), 0)
  const tank = s.create('tank', x + 8, 1.35, z, 3.5, 2.7, 6)
  const pad = s.create('pad', x, 0.21, z + 11, 2.8, 0.42, 2.8)
  const high = s.create('car', x, 85, z, 2, 1.48, 4)
  far.x += 2
  s.now = v.start + 3500
  s.restore()
  sync()
  assert.equal(ground(x, z, scene.earth), profile(0) / 2)
  assert.ok(buildingParts[0].every((p) => scene.removed.has(p.id)))
  assert.equal(far.hp, 0)
  assert.equal(owner.kills, 1)
  assert.equal(target.hp, 100)
  assert.ok(!s.bodies.has(tank.id) && !s.bodies.has(pad.id) && s.bodies.has(high.id))
  assert.ok(s.replacements.some((b) => b.id === tank.id))
  s.now = v.start + 6000
  s.restore()
  assert.equal(sync().volcanoes, undefined)
  assert.equal(ground(x, z, scene.earth), profile(0))
  assert.equal(volcanoShake(v, far.id, s.now), 0)
})

test('lava advances onto the street, cools at one minute and sinks with the shared terrain reset', () => {
  const { s, target, collect, scene, sync } = arena()
  target.x = -106
  const power = collect('volcano')
  const [v] = s.earth.volcanoes
  const r = BASE + 3
  const a = streamAngle(0, r)
  const x = v.x + r * Math.cos(a),
    z = v.z + r * Math.sin(a)
  assert.ok(!inFlow(v, x, z, v.start + 7000))
  s.now = v.start + 12_000
  s.restore()
  assert.ok(inFlow(v, x, z, s.now))
  const burn = () => s.create('pad', x, ground(x, z, s.earth) + 0.21, z, 2.8, 0.42, 2.8)
  const hot = burn()
  s.restore()
  assert.ok(!s.bodies.has(hot.id))
  sync(true)
  assert.ok(scene.earth.volcanoes[0].balls.length)
  s.now = power.until
  const cold = burn()
  s.restore()
  sync()
  assert.equal(streamReach(v, 0, s.now), 0)
  assert.equal(s.bodies.get(cold.id), cold)
  assert.equal(scene.earth.volcanoes[0].balls.length, 0)
  assert.ok(!powerOn(scene, target.id, 'volcano'))
  const saved = s.save()
  const dormant = new Simulation(s.now + 90_000, saved)
  assert.equal(ground(v.x, v.z, dormant.earth), profile(0))
  assert.ok(dormant.removed.size > 0)
  s.now = s.earthRiseAt - EARTH_LIFT_MS / 2
  s.restore()
  sync()
  assert.equal(ground(v.x, v.z, scene.earth), profile(0) / 2)
  s.now = s.earthRiseAt
  s.restore()
  assert.deepEqual(sync().volcanoes, [])
  assert.equal(ground(v.x, v.z, scene.earth), 0)
  assert.equal(new Simulation(s.now + 1, saved).earth.volcanoes.length, 0)
})

test('a lava ball can destroy a tank midair and its next launch has an independent delay', () => {
  const { s, target, collect, sync, scene } = arena()
  target.x = -106
  s.rng = () => 0
  collect('volcano')
  const [v] = s.earth.volcanoes
  s.now = v.nextShot
  s.restore()
  const [ball] = v.balls
  assert.ok(ball.vy > 0)
  sync(true)
  assert.deepEqual(scene.earth.volcanoes[0].balls, [ball])
  const at = ballPosition(v, ball, s.now + 300)
  const tank = s.create('tank', at.x, at.y, at.z, 3.5, 2.7, 6)
  const delay = v.nextShot - s.now
  s.now += 350
  s.restore()
  sync()
  assert.ok(!s.bodies.has(tank.id))
  assert.equal(scene.earth.volcanoes[0].balls.length, 0)
  s.rng = () => 0.8
  s.now = v.nextShot
  s.restore()
  assert.equal(v.balls.length, 1)
  assert.ok(v.nextShot - s.now > delay)
})

test('the last ball lands and cuts a crater after the vent has stopped firing', () => {
  const { s, target, collect, sync, scene } = arena()
  target.x = -106
  const power = collect('volcano')
  const [v] = s.earth.volcanoes
  s.now = power.until - 100
  s.restore()
  // Send the final shot north along the middle of the street, clear of roofs.
  Object.assign(v.balls[0], { vx: 0, vy: 21, vz: -15 })
  sync(true)
  s.now = power.until + 4000
  s.restore()
  sync()
  assert.equal(scene.earth.volcanoes[0].balls.length, 0)
  assert.ok(ground(-106, -15, scene.earth) < -1)
})

test('an active volcano survives a ground reset, a room reload and both players leaving', () => {
  const { s, owner, target, collect, sync, scene } = arena()
  target.x = -106
  s.earthRiseAt = s.now + 15_000
  s.dig({ x: 0, y: 0, z: 40 }, 4, owner.id)
  collect('volcano')
  const [v] = s.earth.volcanoes
  assert.equal(v.resetAt, s.earthRiseAt + EARTH_RISE_MS)
  s.leave(target.id)
  s.leave(owner.id)
  s.now = s.earthRiseAt - 1000
  s.restore()
  sync(true)
  s.now = s.earthRiseAt
  s.restore()
  sync()
  assert.equal(scene.earth.columns.size, 0)
  assert.equal(ground(v.x, v.z, scene.earth), profile(0))
  const reload = new Simulation(s.now + 1, s.save())
  assert.equal(reload.earth.volcanoes[0].resetAt, reload.earthRiseAt)
  assert.ok(streamReach(reload.earth.volcanoes[0], 0, reload.now) > BASE)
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
  assert.equal(target.hp, 100)
  s.player(target, idle(), STEP)
  assert.ok(target.vz < 4)
})

test('black ice leaves health unchanged throughout the effect and at expiry', () => {
  const { s, owner, target, collect, sync, scene } = arena()
  const winter = collect('winter')
  sync(true)
  const start = s.now
  s.step(STEP, start + 999)
  assert.equal(target.hp, 100)
  for (let i = 1; i <= 20; i++) {
    s.step(STEP, start + i * 1000)
    sync()
    assert.equal(scene.bodies.get(target.id)?.hp, 100)
  }
  assert.equal(s.now, winter.until)
  assert.ok(!powerOn(scene, target.id, 'winter'))
  assert.equal(owner.hp, 100)
  assert.equal(owner.kills, 0)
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
  s.drops.push({ ...position(owner), until: s.now + 60_000, kind: 'freeze' })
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
  s.rng = () => 0
  s.hurt(s.create('npc', 0, 0.87, 30, 0.68, 1.74, 0.68), 1, owner.id)
  assert.equal(s.drops.length, 0)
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
  assert.ok(Math.hypot(b.x - target.x, b.z - target.z) > 78)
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
  // Isolate the sweep on an open street with the rival in range.
  Object.assign(b, { x: 0, y: b.h / 2, z: -6, until: s.now })
  robot.target = target.id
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
  assert.equal(scene.drops?.length, 1)
  assert.equal(scene.drops?.[0].kind, 'eyes')
  assert.equal(scene.drops?.[0].y, 1)
  assert.equal(s.bossReturnsAt, 0)
  assert.equal(s.marshalNuke, undefined)
})

test('a lethal sweep switches to the nearest player, including the collector', () => {
  const { s, owner, target, collect, scene, sync } = arena()
  const power = collect('robot')
  const b = s.bodies.get(power.robot!.id)!
  Object.assign(b, { x: 0, z: -6 })
  const next = s.bodies.get(s.join('Next'))!
  Object.assign(next, { x: 0, y: 0.94, z: 55, immune: 0 })
  target.hp = 1
  s.now += landingTime + 2350
  updatePowers(s, STEP)
  assert.equal(target.hp, 0)
  assert.equal(owner.kills, 1)
  sync(true)
  assert.equal(powerOn(scene, owner.id, 'robot')?.robot?.id, b.id)
  assert.equal(power.robot!.aim, undefined)
  owner.hp = 1
  s.now += 2350
  updatePowers(s, STEP)
  assert.equal(owner.hp, 0)
  assert.equal(power.target, next.id)
  s.leave(owner.id)
  assert.ok(s.bodies.has(b.id))
  s.now += 2350
  updatePowers(s, STEP)
  assert.ok(next.hp < 100)
})

test('random landing can use a roof and a distant respawn never relaunches the robot', () => {
  const { s, target, owner, collect } = arena()
  const roof = buildingParts[8].find((p) => p.kind === 'roof')!
  const radius = 2.2 * robotScale
  const rolls = [
    (roof.x - bounds.west - radius) / (mapWidth - 2 * radius),
    (roof.z - bounds.north - radius) / (mapDepth - 2 * radius),
  ]
  const rng = s.rng
  s.rng = () => rolls.shift()!
  const power = collect('robot')
  s.rng = rng
  const b = s.bodies.get(power.robot!.id)!
  assert.ok(Math.hypot(b.x - roof.x, b.z - roof.z) < 0.001)
  s.now += landingTime
  updatePowers(s, STEP)
  assert.ok(Math.abs(b.y - b.h / 2 - roof.y - roof.h / 2) < 0.01)
  s.leave(owner.id)
  s.hurt(target, 100, 0)
  updatePowers(s, STEP)
  assert.equal(power.target, 0)
  s.now += 3000
  s.restore()
  Object.assign(target, { x: -400, z: 100 })
  for (let i = 0; i < 60; i++) {
    const start = position(b)
    s.now += STEP * 1000
    updatePowers(s, STEP)
    assert.ok(Math.hypot(b.x - start.x, b.z - start.z) <= 12 * STEP + 1e-6)
    assert.ok(dist(b, target) < dist(start, target))
    assert.ok(b.grounded && !power.robot!.aim)
  }
  assert.equal(s.effects.filter((e) => e.type === 'launch').length, 1)
  assert.equal(s.bodies.get(b.id), b)
})

test('a robot marches straight through load-bearing walls on its way to a distant player', () => {
  const { s, owner, target, collect } = arena()
  const power = collect('robot')
  const b = s.bodies.get(power.robot!.id)!
  s.leave(owner.id)
  Object.assign(b, { x: -21, z: 29, y: b.h / 2, grounded: true })
  Object.assign(target, { x: -21, z: -190 })
  for (let i = 0; i < 115; i++) {
    s.now += STEP * 1000
    updatePowers(s, STEP)
    assert.ok(Math.abs(b.x + 21) < 0.001)
  }
  assert.ok(b.z < -16 && !power.robot!.aim)
  for (const side of [0, 2])
    assert.ok(buildingParts[0].some((p) => p.kind === 'wall' && p.side === side && s.removed.has(p.id)))
  assert.ok(s.falling.size && s.effects.some((e) => e.sound === 'collapse'))
})

test('laser eyes pierce the city, replicate, excavate terrain and restore normal fire after 30 seconds', () => {
  const { s, owner, target, scene, sync } = arena()
  Object.assign(owner, { x: -21, z: 110 })
  Object.assign(target, { x: -21, z: -380 })
  const npc = s.create('npc', -21, 0.87, -30.5, 0.68, 1.74, 0.68)
  const tank = s.create('tank', -21, 1.5, -120, 3, 3, 6)
  const robot = s.create('robot', owner.x, 21.3, owner.z, 13.2, 42.6, 11.4)
  s.hurt(robot, robot.hp, owner.id)
  updatePowers(s, STEP)
  const eyes = powerOn(s, owner.id, 'eyes')!
  assert.equal(eyes.until, s.now + 30000)
  assert.match(powerNotice(s, owner, eyes), /Hold fire/)
  const input = { ...idle(), weapon: 5, pitch: 0, fire: true }
  s.player(owner, input, STEP)
  sync(true)
  assert.ok(powerOn(scene, owner.id, 'eyes')?.beam)
  assert.equal(npc.hp, 0)
  assert.equal(tank.hp, 0)
  assert.equal(target.hp, 0)
  assert.equal(owner.kills, 1)
  assert.equal(owner.hp, 100)
  for (const side of [0, 2])
    assert.ok(buildingParts[0].some((p) => p.kind === 'wall' && p.side === side && scene.removed.has(p.id)))
  s.now += 200
  sync()
  assert.equal(powerOn(scene, owner.id, 'eyes')?.beam, undefined)
  Object.assign(owner, { x: 0, z: 40, cooldown: 0 })
  s.player(owner, { ...input, pitch: -1.3 }, STEP)
  sync()
  assert.ok(scene.earth.columns.size > 0)
  assert.ok(ground(0, 39, scene.earth) < -1)
  s.now = eyes.until - 1
  s.restore()
  assert.ok(powerOn(s, owner.id, 'eyes'))
  s.now++
  s.restore()
  assert.ok(!powerOn(s, owner.id, 'eyes'))
  assert.ok(!s.bodies.has(robot.id))
  shoot(s, owner, idle())
  assert.ok(s.effects.some((e) => e.type === 'shot'))
})

test('a lone player can use a robot drop without an opponent', () => {
  const { s, owner, target } = arena()
  s.leave(target.id)
  s.drops.push({ ...position(owner), until: s.now + 60_000, kind: 'eyes' })
  updatePowers(s, STEP)
  assert.ok(powerOn(s, owner.id, 'eyes'))
  assert.equal(s.drops.length, 0)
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
