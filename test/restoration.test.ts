import { ladderNear } from '../src/shared/structures.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { stick } from '../src/shared/bombs.ts'
import { pullPart } from '../src/shared/gravity.ts'
import { buildingParts, buildings, ground, ladders, RESTORE_MS } from '../src/shared/map.ts'
import { wheelHeight } from '../src/shared/physics.ts'
import { Simulation } from '../src/shared/simulation.ts'
import { BUILDING_RESET, RESET, STEP, type Body, type SceneState } from '../src/shared/state.ts'
import { trace } from '../src/shared/weapons.ts'
import { decode, Encoder } from '../src/shared/wire.ts'

function room() {
  const s = new Simulation(1000)
  for (const b of s.bodies.values()) if (b.kind !== 'train') s.bodies.delete(b.id)
  const p = s.bodies.get(s.join('Passenger'))!
  const scene: SceneState = { bodies: new Map(), removed: new Map(), craters: [] }
  const encoder = new Encoder()
  function sync(full = false) {
    const packet = encoder.snapshot(s, full)
    decode(scene, JSON.parse(JSON.stringify(packet)))
    return packet
  }
  return { s, p, scene, sync }
}

function standing(b: Body, y: number) {
  assert.ok(Math.abs(b.y - b.h / 2 - y) < 1e-6, b.kind + ' feet at ' + (b.y - b.h / 2) + ', expected ' + y)
  assert.ok(b.grounded)
  assert.ok(Math.abs(b.vy) < 1e-6)
}

test('a collapsed building carries people, vehicles, cargo and pickups vertically through the final tick', () => {
  const { s, p, scene, sync } = room()
  const { x, z } = buildings[0]
  const roof = ladders[0].top
  assert.equal(BUILDING_RESET, 60_000)
  const until = s.now + BUILDING_RESET
  for (const panel of buildingParts[0]) if (panel.kind === 'wall' && !panel.level) s.breakPart(panel, 'blast')
  s.resolveSupport()
  // Let the collapse finish before anyone arrives.
  s.falling.clear()
  Object.assign(p, { x, z: z + 4, y: p.h / 2 })
  const car = s.create('car', x - 4, 0.74, z - 6, 2, 1.48, 4.45)
  const driver = s.bodies.get(s.join('Driver'))!
  driver.ride = car.id
  const pad = s.create('pad', x + 4, 0.21, z + 9, 2.8, 0.42, 2.8)
  const block = s.create('block', x - 3, 0.6, z + 9, 1.2, 1.2, 1.2)
  block.source = buildingParts[0][0].id
  // Only the rear of this parked car extends over the foundation.
  const edge = s.create('car', x, 0.74, z - 15, 2, 1.48, 4.45)
  const outside = s.create('pad', x + 11, 0.21, z + 9, 2.8, 0.42, 2.8)
  const bomb = s.create('bomb', x + 4, 0.1, z - 8, 0.2, 0.2, 0.2)
  stick(bomb, { ground: true })
  s.nuke = { x, y: 1, z: z - 10, owner: 0, target: 0, remaining: 0 }
  s.step(STEP, until - RESTORE_MS - 1)
  assert.equal(s.rising.size, 0)
  sync(true)
  const riders = [p, car, pad, block, edge]
  const positions = riders.map(({ x, z }) => [x, z])
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    s.step(STEP, until - RESTORE_MS * (1 - fraction))
    sync()
    for (const b of riders) standing(b, roof * fraction)
    assert.deepEqual(
      riders.map(({ x, z }) => [x, z]),
      positions,
    )
    assert.equal(driver.y, car.y + car.h / 2 - 0.35)
    assert.ok(Math.abs(s.nuke.y - (roof * fraction + 1)) < 1e-6)
    assert.ok(Math.abs(bomb.y - bomb.h / 2 - roof * fraction) < 1e-6)
    standing(outside, 0)
    if (fraction === 0.5) {
      const box = scene.rising!.get(0)!
      assert.ok(Math.abs(box.y + box.h / 2 - roof / 2) < 0.01)
      const resumed = new Simulation(s.now, s.save())
      assert.deepEqual(resumed.rising.get(0), s.rising.get(0))
      resumed.step(STEP, until + 1)
      standing(resumed.bodies.get(car.id)!, roof)
    }
  }
  assert.equal(scene.rising?.size, 0)
  assert.equal(s.removed.size, 0)
  s.step()
  for (const b of riders) standing(b, roof)
})

test('the roof hatch stays closed until its passenger walks clear', () => {
  const { s, p, scene, sync } = room()
  const flight = buildingParts[0].find((q) => q.kind === 'stairs')!
  const until = s.now + RESTORE_MS
  for (const panel of buildingParts[0]) s.removed.set(panel.id, until)
  Object.assign(p, { x: flight.x, z: flight.z, y: p.h / 2 })
  s.step(STEP, until - 50)
  s.step(STEP, until)
  for (let i = 0; i < 12; i++) s.step()
  standing(p, ladders[0].top)
  sync(true)
  assert.deepEqual(scene.covers, [0])
  s.inputs.get(p.id)!.move = -1
  for (let i = 0; i < 12; i++) s.step()
  sync()
  assert.ok(!scene.covers?.length)
  standing(p, ladders[0].top)
})

test('a standing building stays put when a single panel is repaired', () => {
  const { s, p } = room()
  const { x, z } = buildings[0]
  Object.assign(p, { x, z: z + 4, y: p.h / 2 })
  s.breakPart(buildingParts[0][0], 'blast')
  s.resolveSupport()
  s.step(STEP, s.now + BUILDING_RESET - 100)
  assert.equal(s.rising.size, 0)
  s.step(STEP, s.now + 100)
  standing(p, 0)
})

test('repairing a foundation tile lifts a player out of the crater to the ground floor', () => {
  const { s, p } = room()
  const b = buildings[0]
  const tile = buildingParts[0].find(
    (q) => q.kind === 'floor' && !q.level && q.x === b.x - 2 && q.z === b.z + 4,
  )!
  const { x, z } = tile
  s.craters.push({ x, y: b.base, z, radius: 16, until: s.now + RESET })
  s.breakPart(tile, 'blast')
  Object.assign(p, { x, z, y: ground(x, z, s.craters) + p.h / 2 })
  s.step(STEP, s.now + BUILDING_RESET)
  assert.deepEqual([p.x, p.z], [x, z])
  standing(p, b.base)
})

test('craters fill in place and carry wheel contacts, players, sleeping props and bombs to grade', () => {
  const { s, p, scene, sync } = room()
  const x = -365,
    z = 80,
    until = s.now + RESET
  s.craters.push({ x, y: 0, z, radius: 12, until })
  const car = s.create('car', x, 0.74, z, 2, 1.48, 4.45)
  car.y += wheelHeight(car, s).height
  Object.assign(p, { x: x + 5, z, y: ground(x + 5, z, s.craters) + p.h / 2 })
  const pad = s.create('pad', x - 5, ground(x - 5, z, s.craters) + 0.21, z, 2.8, 0.42, 2.8)
  const bomb = s.create('bomb', x, 0.1, z - 5, 0.2, 0.2, 0.2)
  stick(bomb, { ground: true })
  const bottom = ground(p.x, p.z, s.craters)
  sync(true)
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    s.step(STEP, until - RESTORE_MS * (1 - fraction))
    const packet = sync()
    if (fraction < 1) assert.equal(packet.craters, undefined)
    const height = bottom * (1 - fraction)
    standing(p, height)
    standing(pad, height)
    standing(bomb, height)
    standing(car, wheelHeight(car, s).height)
    assert.ok(Math.abs(ground(p.x, p.z, scene.craters) - height) < 1e-6)
    if (fraction === 0.5) {
      const resumed = new Simulation(until + 1, s.save())
      standing(resumed.bodies.get(pad.id)!, 0)
    }
  }
  assert.equal(scene.craters.length, 0)
  assert.equal(s.craters.length, 0)
  standing(car, 0)
})

test('an overlapping crater retains its own depth and repair deadline', () => {
  const { s } = room()
  const x = -365,
    z = 80
  const later = { x, y: 0, z, radius: 5, until: s.now + RESET }
  s.craters.push({ ...later, until: s.now + RESTORE_MS }, later)
  s.now += RESTORE_MS / 2
  s.restore()
  assert.ok(Math.abs(ground(x, z, s.craters) - 1.5 * ground(x, z, [later])) < 1e-6)
  s.now += RESTORE_MS / 2
  s.restore()
  assert.equal(ground(x, z, s.craters), ground(x, z, [later]))
})

test('a stack in a crater rises intact when a building returns through it', () => {
  const { s, p } = room()
  const { x, z } = buildings[0]
  const until = s.now + RESTORE_MS
  for (const q of buildingParts[0]) s.removed.set(q.id, until)
  s.craters.push({ x, y: 0, z, radius: 10, until: s.now + RESET })
  const start = ground(x, z, s.craters)
  const blocks = [0, 1].map((i) => {
    const block = s.create('block', x, start + i + 0.5, z, 1, 1, 1)
    block.source = buildingParts[0][0].id
    return block
  })
  Object.assign(p, { x, z, y: start + 2 + p.h / 2 })
  for (let i = 0; i <= 150; i++) {
    s.step(STEP, until - RESTORE_MS + (i * RESTORE_MS) / 150)
    const top = start + (ladders[0].top - start) * (i / 150)
    for (const [j, b] of [...blocks, p].entries()) {
      standing(b, top + j)
      assert.deepEqual([b.x, b.z], [x, z])
    }
  }
})

test('a building stays solid down to the crater floor during and after its rise', () => {
  const { s, p, scene, sync } = room()
  const b = buildings[0]
  const x = b.x + b.w / 2
  const z = b.z
  const until = s.now + RESTORE_MS
  for (const panel of buildingParts[0]) s.removed.set(panel.id, until)
  s.craters.push({ x, y: b.base, z, radius: 32, until: s.now + RESET })
  const bottom = ground(x, z, s.craters)
  const eye = { x: x + 2, y: bottom + 1, z }
  const inward = { x: -1, y: 0, z: 0 }
  for (const fraction of [0.25, 0.9, 1]) {
    s.now = until - RESTORE_MS * (1 - fraction)
    s.restore()
    sync(fraction === 0.25)
    for (const state of [s, scene]) {
      assert.equal(ground(x, z, state.craters), bottom)
      assert.equal(trace(state, p, eye, inward, 5).point.x, x)
    }
  }
  const tile = trace(s, p, eye, inward, 5).part!
  assert.equal(tile.kind, 'floor')
  const block = pullPart(s, tile, p.id)
  assert.equal(block.h, 0.2)
  assert.equal(block.y + block.h / 2, b.base)
  s.bodies.delete(block.id)
  assert.equal(trace(s, p, eye, inward, 5).point.x, eye.x - 5)
})

test('a crater at the terrain depth limit starts lifting immediately', () => {
  const { s, p } = room()
  const x = -365,
    z = 80
  for (let i = 0; i < 8; i++) s.craters.push({ x, y: 0, z, radius: 32, until: s.now + RESTORE_MS })
  const bottom = ground(x, z, s.craters)
  Object.assign(p, { x, z, y: bottom + p.h / 2 })
  s.step()
  assert.ok(p.y - p.h / 2 > bottom)
  standing(p, ground(x, z, s.craters))
})

test('a fresh ladder carries climbers with the rising roof and reconnects after anchor damage', () => {
  const { s, p, sync, scene } = room()
  const l = ladders[0]
  const input = s.inputs.get(p.id)!
  const until = s.now + RESTORE_MS + 100
  for (const q of buildingParts[0]) s.removed.set(q.id, until)
  Object.assign(p, { x: l.x, z: l.z, y: p.h / 2 })
  assert.equal(ladderNear(s, p), 0)
  s.step(STEP, until - RESTORE_MS / 2)
  sync(true)
  assert.equal(ladderNear(scene, scene.bodies.get(p.id)!), 1)
  input.use = true
  s.player(p, input, STEP)
  assert.equal(p.ladder, 1)
  s.step(STEP, until - RESTORE_MS / 4)
  assert.equal(p.ladder, 1)
  assert.ok(Math.abs(p.y - p.h / 2 - l.top / 4) < 1e-6)
  input.move = 1
  for (let i = 0; i < 30 && p.ladder; i++) s.player(p, input, STEP)
  standing(p, l.top * 0.75)
  input.move = 0
  s.step(STEP, until)
  standing(p, l.top)
  assert.equal(ladderNear(s, p), 1)
  input.use = true
  input.move = -1
  for (let i = 0; i < 55 && (input.use || p.ladder); i++) s.player(p, input, STEP)
  standing(p, 0)
  s.breakPart(
    buildingParts[0].find((q) => q.id === l.anchors[0])!,
    'blast',
  )
  assert.equal(ladderNear(s, p), 0)
  s.now += BUILDING_RESET
  s.restore()
  assert.equal(ladderNear(s, p), 1)
})
