import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulation } from '../src/shared/simulation.ts'
import { CLIMB_SPEED, ladderNear, unsupported } from '../src/shared/structures.ts'
import { buildingParts, buildings, ladders, parts, storey } from '../src/shared/map.ts'
import { BUILDING_RESET, RESET, STEP, skinTones, type SceneState } from '../src/shared/state.ts'
import { focus, shoot, hold, release } from '../src/shared/weapons.ts'
import { Encoder, decode } from '../src/shared/wire.ts'
import { moveTrain } from '../src/shared/train.ts'

function city() {
  const s = new Simulation(5000),
    p = s.bodies.get(s.join('me'))!,
    input = s.inputs.get(p.id)!
  // These fixtures exercise specific geometry on Ocean Drive.
  Object.assign(p, { x: 1.6, y: 0.94, z: 12 })
  const view: SceneState = { bodies: new Map(), removed: new Map(), craters: [] }
  const encoder = new Encoder()
  function sync(full = false) {
    decode(view, encoder.snapshot(s, full))
  }
  return { s, p, input, view, sync }
}

test('each entrance, flight and exterior ladder can be used in both directions', () => {
  const { s, p, input, view, sync } = city()
  function walk(x: number, z: number, feet: number, yaw: number, ticks: number) {
    Object.assign(p, { x, z, y: feet + p.h / 2, vx: 0, vy: 0, vz: 0, grounded: true, ladder: 0 })
    input.move = 1
    input.yaw = yaw
    for (let j = 0; j < ticks; j++) s.player(p, input, STEP)
  }
  sync(true)
  for (const [id, b] of buildings.entries()) {
    assert.deepEqual(unsupported(id, s.removed), [])
    const flights = buildingParts[id].filter((v) => v.kind === 'stairs')
    assert.equal(flights.length, b.floors)
    for (const stair of flights) {
      const h = stair.level * storey
      walk(stair.x - 4.5, stair.z, h, Math.PI / 2, 35)
      assert.ok(p.x > stair.x + 4 && Math.abs(p.y - p.h / 2 - h - stair.h) < 0.02, 'up ' + id)
      walk(stair.x + 4.5, stair.z, h + stair.h, -Math.PI / 2, 54)
      assert.ok(p.x < stair.x - 4 && Math.abs(p.y - p.h / 2 - h) < 0.1, 'down ' + id)
    }
    const door = buildingParts[id].find((q) => q.kind === 'entry')!
    const side = b.z > 90 ? -1 : 1
    walk(door.x, door.z + 1.25 * side, 0, side === 1 ? 0 : Math.PI, 12)
    assert.ok((p.z - door.z) * side < -0.5, 'entry ' + id)
    walk(door.x, door.z - 1.25 * side, 0, side === 1 ? Math.PI : 0, 12)
    assert.ok((p.z - door.z) * side > 0.5, 'exit ' + id)
    const l = ladders[id]
    assert.equal(l.anchors.length, b.floors)
    walk(l.x, l.z, 0, 0, 0)
    for (const move of [1, -1]) {
      assert.equal(ladderNear(s, p), id + 1)
      input.use = true
      input.move = move
      s.player(p, input, STEP)
      sync()
      assert.equal(view.bodies.get(p.id)!.ladder, id + 1)
      for (let n = 0; n < Math.ceil(l.top / (STEP * CLIMB_SPEED)); n++) s.player(p, input, STEP)
      assert.equal(p.ladder, 0)
      assert.ok(move > 0 ? p.x < l.x - 1 && p.y > l.top + 0.89 : p.x > l.x && p.y < 1, 'ladder ' + id)
    }
  }
})

test('removing support brings down the entire span and replicates motion through landing', () => {
  const { s, p, view, sync } = city()
  const parts = buildingParts[0]
  const groundWalls = parts.filter((q) => q.kind === 'wall' && !q.level)
  const roof = parts.find((q) => q.kind === 'roof')!
  Object.assign(p, { x: buildings[0].x, z: buildings[0].z, immune: 0 })
  sync(true)
  for (const q of groundWalls) s.breakPart(q, 'blast')
  s.resolveSupport()
  for (const q of parts) {
    if (q.kind === 'floor' && !q.level) assert.ok(!s.removed.has(q.id))
    else if (!groundWalls.includes(q)) assert.ok(s.falling.has(q.id), q.kind + ' ' + q.id)
  }
  sync()
  assert.equal(view.falling?.get(roof.id), 0)
  assert.ok(view.removed.has(roof.id))
  for (let i = 0; i < 10; i++) s.step()
  sync()
  assert.ok(view.falling!.get(roof.id)! > 1)
  for (let i = 0; i < 60; i++) s.step()
  sync()
  assert.equal(view.falling!.size, 0)
  assert.ok(p.hp < 100)
  assert.ok(s.removed.has(roof.id))
  s.now += RESET
  s.restore()
  assert.ok(!parts.some((q) => s.removed.has(q.id)))
})

test('an upper storey can fail independently and repairs with its supporting walls', () => {
  const { s } = city()
  const parts = buildingParts[0]
  const walls = parts.filter((q) => q.kind === 'wall' && q.level === 1)
  s.breakPart(walls[0], 'grab')
  s.resolveSupport()
  assert.equal(s.falling.size, 0)
  s.now += 10000
  for (const q of walls.slice(1)) s.breakPart(q, 'train')
  s.resolveSupport()
  for (const q of parts) {
    if (q.level > 1) assert.ok(s.falling.has(q.id))
    if (!q.level || (q.level === 1 && q.kind === 'floor')) assert.ok(!s.removed.has(q.id))
  }
  const deadlines = new Set(parts.map((q) => s.removed.get(q.id)).filter(Boolean))
  assert.equal(deadlines.size, 1)
  assert.equal(deadlines.has(s.now + BUILDING_RESET), true)
})

test('bullets and vehicle impacts leave buildings intact, both blasts and trains can destroy them', () => {
  const { s, p, input } = city()
  Object.assign(input, { yaw: -Math.PI / 2, pitch: -0.05, weapon: 1 })
  const wall = focus(s, p, input).part!
  assert.equal(wall.kind, 'wall')
  s.rng = () => 0
  for (let i = 0; i < 20; i++) shoot(s, p, input)
  const car = s.bodies.get(1)!
  Object.assign(car, { x: -8, z: 5, vx: -24, yaw: -Math.PI / 2 })
  for (let i = 0; i < 8; i++) s.step()
  assert.ok(car.hp < 100 && car.hp > 0)
  assert.ok(!buildingParts[0].some((q) => s.removed.has(q.id)))
  for (const q of buildingParts[0]) {
    assert.equal(s.breakPart(q, 'impact'), false)
    assert.equal(s.breakPart(q, 'bullet'), false)
  }
  s.explode({ ...wall }, 4, p.id)
  assert.ok(s.removed.has(wall.id))
  assert.ok(![...s.bodies.values()].some((b) => b.kind === 'block'))
  const other = buildingParts[0].find((q) => q.kind === 'wall' && !q.level && !s.removed.has(q.id))!
  Object.assign(s.train[0], { x: other.x, z: other.z })
  s.derailed = s.now + 10000
  moveTrain(s, 0)
  assert.ok(s.removed.has(other.id))
})

test('a gravity gun saves the pulled block intact even as the building collapses', () => {
  const { s, p, input } = city()
  Object.assign(input, { yaw: -Math.PI / 2, pitch: -0.05, weapon: 4 })
  p.weapon = 4
  const wall = focus(s, p, input).part!
  for (const q of buildingParts[0]) if (!q.level && q.kind === 'wall' && q !== wall) s.breakPart(q, 'train')
  shoot(s, p, input)
  s.resolveSupport()
  const block = s.bodies.get(p.held)!
  assert.equal(block.source, wall.id)
  assert.ok(s.falling.size > 0 && !s.falling.has(wall.id))
  release(s, p, false)
  s.hurt(block, 500, p.id)
  assert.ok(block.hp > 0 && s.bodies.has(block.id))
  s.explode({ ...block }, 4, p.id)
  assert.ok(!s.bodies.has(block.id))
})

test('a loose panel needs ten uninterrupted seconds at rest before it disappears', () => {
  const { s, p, input, sync, view } = city()
  Object.assign(input, { yaw: -Math.PI / 2, pitch: -0.05, weapon: 4 })
  p.weapon = 4
  shoot(s, p, input)
  s.resolveSupport()
  const block = s.bodies.get(p.held)!
  const repair = s.now + BUILDING_RESET
  s.now += 11_000
  s.restore()
  assert.equal(p.held, block.id)
  release(s, p, true)
  s.now += 11_000
  s.restore()
  assert.ok(s.bodies.has(block.id))

  Object.assign(block, { grounded: true, vx: 0, vy: 0, vz: 0 })
  s.restore()
  s.now += 9000
  hold(s, p, block)
  s.restore()
  release(s, p, false)
  block.grounded = true
  s.restore()
  s.now += 9999
  s.restore()
  sync(true)
  assert.ok(view.bodies.has(block.id))
  const restored = new Simulation(s.now, s.save())
  for (const room of [s, restored]) {
    room.now++
    room.restore()
    assert.ok(!room.bodies.has(block.id))
    assert.equal(room.removed.get(block.source), repair)
  }
  assert.equal(p.held, 0)
  sync()
  assert.ok(!view.bodies.has(block.id))
  assert.ok(view.removed.has(block.source))
})

test('a thrown pedestrian dies on a hard landing and remains down', () => {
  const { s, p } = city()
  const n = s.create('npc', p.x, 0.87, p.z - 2, 0.68, 1.74, 0.68)
  hold(s, p, n)
  release(s, p, true)
  for (let i = 0; i < 130; i++) s.step()
  assert.equal(n.hp, 0)
  assert.equal(n.stun, 0)
})

test('skin tone is replicated independently of player order and validated', () => {
  const { s, view, sync } = city()
  for (const tone of [7, 2, 0, 99, -1, NaN]) {
    const id = s.join('test', tone)
    sync()
    const style = view.bodies.get(id)!.style
    assert.ok(skinTones[style])
    if (skinTones[tone]) assert.equal(style, tone)
  }
})

test('walking toward a ladder climbs it without pressing use', () => {
  const { s, p, input } = city()
  const ladder = ladders[0]
  Object.assign(p, { x: ladder.x + 0.5, z: ladder.z, y: p.h / 2, grounded: true })
  input.yaw = -Math.PI / 2
  input.move = 1
  s.player(p, input, STEP)
  assert.equal(p.ladder, 1)
  assert.equal(p.vy, 9.6)
  for (let i = 0; i < Math.ceil(ladder.top / (STEP * CLIMB_SPEED)); i++) s.player(p, input, STEP)
  assert.equal(p.ladder, 0)
  input.move = -1
  s.player(p, input, STEP)
  assert.equal(p.ladder, 1)
  assert.equal(p.vy, -9.6)
})

test('rooms saved on a larger map ignore missing panels without resetting valid damage', () => {
  const { s, view, sync } = city()
  const wall = buildingParts[0][0]
  const missing = parts.length + 100
  for (const id of [wall.id, missing]) {
    s.removed.set(id, s.now + BUILDING_RESET)
    const b = s.create('block', 0, 2, 0, 4, 3.6, 0.44)
    b.source = id
    b.until = s.now + BUILDING_RESET
  }
  s.falling.set(missing, 1)
  sync(true)
  const restored = new Simulation(s.now, s.save())
  for (const state of [view, restored]) {
    assert.ok(state.removed.has(wall.id))
    assert.ok(!state.removed.has(missing))
    assert.ok(!state.falling?.has(missing))
    const blocks = [...state.bodies.values()].filter((b) => b.kind === 'block')
    assert.deepEqual(
      blocks.map((b) => b.source),
      [wall.id],
    )
  }
})
