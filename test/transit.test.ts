import test from 'node:test'
import assert from 'node:assert/strict'
import { Earth } from '../src/shared/earth.ts'
import { grind, grindTarget } from '../src/shared/grind.ts'
import { bridges, ground, nearScenery, riverLevel, surface } from '../src/shared/map.ts'
import { integrate } from '../src/shared/physics.ts'
import { loop, railPose, railSamples, stationDistance } from '../src/shared/railway.ts'
import { Simulation } from '../src/shared/simulation.ts'
import { BUILDING_RESET, STEP, type SceneState } from '../src/shared/state.ts'
import { entrance, line, station } from '../src/shared/subway.ts'
import { carSpacing, moveTrain } from '../src/shared/train.ts'
import { sectionLength } from '../src/shared/transit.ts'
import { trace } from '../src/shared/weapons.ts'
import { decode, Encoder } from '../src/shared/wire.ts'

function setup() {
  const s = new Simulation(1000)
  for (const b of s.bodies.values()) if (b.kind !== 'train') s.bodies.delete(b.id)
  const p = s.bodies.get(s.join('Engineer'))!
  Object.assign(p, { x: 0, y: p.h / 2, z: 40 })
  return { s, p }
}

test('the leading wheels reach a track end, derail once and recover on a continuous stretch', () => {
  const { s, p } = setup()
  const cut = s.distance + 22
  s.explode(railPose(cut), 2, p.id)
  assert.ok(s.earth.transit.gap(cut))
  moveTrain(s, 1)
  assert.equal(s.derailed, 0)
  for (let i = 0; i < 60 && !s.derailed; i++) moveTrain(s, STEP)
  assert.ok(s.derailed)
  assert.ok(s.distance < cut)
  assert.ok(s.earth.transit.gap(s.distance + 4.3, s.distance + 4.3 + 8 * STEP))
  assert.equal(s.stats.get(p.id)!.trains, 1)
  s.now = s.derailed
  moveTrain(s, STEP)
  assert.equal(s.derailed, 0)
  assert.ok(!s.earth.transit.gap(s.distance - 4 * carSpacing - 4.3, s.distance + 4.3))
  assert.equal(s.stats.get(p.id)!.trains, 1)
})

test('a train coasts into a cut and stays there until it can rejoin intact track', () => {
  const { s, p } = setup()
  const engine = s.train[0]
  const cut = railPose(s.distance + 22)
  assert.ok(s.dig(cut, 14, p.id))
  for (let i = 0; i < 240; i++) {
    s.now += STEP * 1000
    moveTrain(s, STEP)
  }
  assert.ok(s.derailed && engine.grounded && engine.y < -5)
  assert.ok(Math.abs(engine.x - cut.x) < 4)
  assert.ok(Math.hypot(engine.vx, engine.vz) < 0.001)
  const saved = new Simulation(s.now, s.save())
  moveTrain(saved, STEP)
  assert.equal(saved.train[0].y, engine.y)
  saved.now = saved.derailed
  moveTrain(saved, STEP)
  assert.ok(!saved.derailed && !saved.thrownTrain)
  assert.ok(!saved.earth.transit.gap(saved.distance - 4 * carSpacing, saved.distance))
})

test('a gap across the loop seam releases a grinder and prevents reacquisition', () => {
  const { s, p } = setup()
  const d = loop - 0.6
  Object.assign(p, railPose(d), { y: p.h / 2 })
  const target = grindTarget(p, s.earth.transit)!
  assert.ok(target)
  s.explode(railPose(sectionLength / 2), 0.8, p.id)
  p.grind = target
  grind(p, STEP, s.earth.transit)
  assert.equal(p.grind, undefined)
  Object.assign(p, railPose(sectionLength / 2), { y: p.h / 2 })
  assert.equal(grindTarget(p, s.earth.transit), undefined)
  s.distance = loop - 4.4
  moveTrain(s, STEP)
  assert.ok(s.derailed)
})

test('blowing out a bridge arch releases a stuck pipe bomb and drops road traffic into the river', () => {
  const { s, p } = setup()
  const b = bridges[0]
  const bomb = s.create('bomb', b.x, 0.15, b.z, 0.22, 0.22, 0.22)
  bomb.owner = p.id
  for (let i = 0; i < 5; i++) integrate(bomb, s, STEP, () => false)
  assert.ok(Math.abs(bomb.y - 0.11) < 0.001)
  const car = s.create('car', b.x + 3, 0.74, b.z, 2, 1.48, 4.45)
  car.grounded = true
  assert.ok(nearScenery(b.x, b.z, b.w, s.earth).length)
  s.explode({ x: b.x, y: 11, z: b.z }, 2, p.id)
  assert.ok(ground(b.x, b.z, s.earth) < riverLevel)
  assert.equal(nearScenery(b.x, b.z, b.w, s.earth).length, 0)
  integrate(bomb, s, STEP, () => false)
  assert.ok(bomb.vy < 0 && bomb.y > 0, 'lose the mount and fall from the deck')
  for (let i = 0; i < 25; i++) s.step()
  assert.ok(car.y < riverLevel)
  s.now = 1000 + BUILDING_RESET
  s.restore()
  assert.equal(ground(b.x, b.z, s.earth), 0)
  assert.ok(car.y < riverLevel)
})

test('rail bridges cut their entire crossing, replicate, persist through Earth Rise and repair', () => {
  const { s, p } = setup()
  const encoder = new Encoder()
  const scene = (): SceneState => ({ earth: new Earth(), bodies: new Map(), removed: new Map() })
  const client = scene()
  decode(client, encoder.snapshot(s, true))
  s.earthRiseAt = s.now + 2000
  s.dig({ x: 0, y: -8, z: 41 }, 3, p.id)
  for (const b of bridges.filter((b) => b.rail)) {
    const d = railSamples.findIndex((r) => Math.hypot(r.x - b.x, r.z - b.z) < 1)
    assert.ok(d >= 0)
    s.explode({ x: b.x, y: 7, z: b.z }, 2, p.id)
    for (const t of [d - 20, d, d + 20]) assert.ok(s.earth.transit.gap(t))
    s.distance = d - 28
    moveTrain(s, 0)
    assert.ok(s.derailed)
    s.derailed = 0
  }
  decode(client, encoder.snapshot(s, false))
  const late = scene()
  decode(late, encoder.snapshot(s, true))
  const saved = new Simulation(s.now, s.save())
  for (const other of [late, client, saved])
    assert.deepEqual([...other.earth.transit.broken.keys()], [...s.earth.transit.broken.keys()])
  s.now = s.earthRiseAt
  s.restore()
  decode(client, encoder.snapshot(s, false))
  assert.equal(client.earth.transit.broken.size, 2)
  s.now += BUILDING_RESET
  s.restore()
  decode(client, encoder.snapshot(s, false))
  assert.equal(client.earth.transit.broken.size, 0)
})

test('Central Station loses its entrance and platform, skips its stop, and brings riders up on repair', () => {
  const { s, p } = setup()
  const x = station.stop
  const z = station.edge + 2
  s.explode({ x: entrance.east - 2, y: 3.6, z: entrance.z }, 3, p.id)
  assert.ok(!s.earth.transit.stationOpen)
  assert.equal(surface(entrance.east - 2, entrance.z, s.earth, 1), line.bed)
  assert.equal(surface(x, z, s.earth, -9), line.bed)
  s.distance = stationDistance - 1
  moveTrain(s, 0.25)
  assert.ok(s.distance > stationDistance && !s.stationUntil && !s.derailed)
  Object.assign(p, { x, z, y: line.bed + p.h / 2 })
  s.now += BUILDING_RESET
  s.restore()
  assert.equal(p.y, station.platform + p.h / 2)
  assert.ok(s.earth.transit.stationOpen)
  s.distance = stationDistance - 0.1
  moveTrain(s, 0.25)
  assert.equal(s.distance, stationDistance)
  assert.ok(s.stationUntil > s.now)
  s.explode(railPose(stationDistance), 2, p.id)
  moveTrain(s, STEP)
  assert.ok(s.derailed)
})

test('a deep tunnel preserves the track, an open cut keeps it broken until the soil returns', () => {
  const { s, p } = setup()
  const distance = s.distance + 34
  const at = railPose(distance)
  s.dig({ ...at, y: -12 }, 4, p.id)
  assert.ok(!s.earth.transit.gap(distance))
  s.dig(at, 5, p.id)
  assert.ok(s.earth.transit.gap(distance))
  s.now += BUILDING_RESET
  s.restore()
  assert.ok(s.earth.transit.gap(distance))
  s.now = s.earthRiseAt
  s.restore()
  assert.ok(!s.earth.transit.gap(distance))
})

test('aiming hits a bridge crossbeam until the crossing is destroyed', () => {
  const { s, p } = setup()
  const { x, z } = bridges[0]
  const aim = () => trace(s, p, { x, y: 11, z: z - 12 }, { x: 0, y: 0, z: 1 }, 24).point
  assert.ok(Math.abs(aim().z - z) < 0.25)
  s.explode(aim(), 2, p.id)
  assert.equal(aim().z, z + 12)
})
