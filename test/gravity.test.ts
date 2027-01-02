import { Earth } from '../src/shared/earth.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { LAUNCH_PIECES, gather, pullPart, rollBalls } from '../src/shared/gravity.ts'
import { Simulation } from '../src/shared/simulation.ts'
import { idle, RESPAWN, STEP, type SceneState } from '../src/shared/state.ts'
import { bounds, bridges, ground, parts, storey } from '../src/shared/map.ts'
import { dist } from '../src/shared/math.ts'
import { shoot } from '../src/shared/weapons.ts'
import { Group } from 'three'
import { gravityField } from '../src/render/gravity.ts'
import { decode, Encoder } from '../src/shared/wire.ts'

// Open stretch of the western perimeter road. Keep the train and the real map.
function setup() {
  const s = new Simulation(1000)
  const p = s.bodies.get(s.join('Pilot'))!
  for (const b of s.bodies.values()) if (b !== p && b.kind !== 'train') s.bodies.delete(b.id)
  Object.assign(p, { x: -424, y: 0.94, z: -154 })
  function ticks(n: number) {
    for (let i = 0; i < n; i++) s.step()
  }
  function fire(down: boolean) {
    s.input(p.id, { ...idle(), weapon: 4, pitch: 0, fire: down })
    ticks(1)
  }
  function charge(count = LAUNCH_PIECES) {
    for (let i = 0; i < count; i++) s.create('pad', p.x, 0.21, p.z - 4 - 3 * i, 2.8, 0.42, 2.8)
    fire(true)
    ticks(35)
    const ball = s.bodies.get(p.held)!
    assert.equal(ball.pieces?.length, count)
    return ball
  }
  return { s, p, fire, ticks, charge }
}

test('charging continues past sixteen pieces', () => {
  const { s, p, charge } = setup()
  const ball = charge()
  for (let i = 0; i < 16; i++) s.create('pad', p.x, p.y, p.z - 6, 1, 1, 1)
  for (let i = 0; i < 8; i++) gather(s, p)
  assert.equal(ball.pieces!.length, LAUNCH_PIECES + 16)
})

test('a rolling ball keeps every piece as it rolls', () => {
  const { s, p, ticks, fire, charge } = setup()
  const ball = charge()
  const width = ball.w
  const ids = ball.pieces!.slice()
  fire(false)
  assert.equal(p.held, 0)
  assert.equal(ball.holder, 0)
  ticks(30)
  assert.ok(p.z - ball.z > 48)
  assert.deepEqual(ball.pieces, ids)
  for (const id of ids) assert.equal(s.bodies.get(id)?.holder, ball.id)
  assert.equal(ball.w, width)
})

test('the hand action cancels a charge until fire is released', () => {
  const { s, p, ticks, charge } = setup()
  const ball = charge()
  const ids = ball.pieces!.slice()
  s.input(p.id, { ...idle(), weapon: 4, fire: true, use: true })
  ticks(25)
  assert.equal(p.held, 0)
  assert.ok(!s.bodies.has(ball.id))
  for (const id of ids) assert.ok(!s.bodies.has(id))
  assert.equal(s.clouds.length, 1)
  assert.equal(s.clouds[0].breakup, undefined)
})

test('partial charges follow aim, ignore occupied and distant cars and can be topped up', () => {
  const { s, p, fire, ticks, charge } = setup()
  const ball = charge(LAUNCH_PIECES - 1)
  fire(false)
  const width = ball.w
  // Face east from outside the grab radius of the western apartment walls.
  p.x = -444
  const driver = s.bodies.get(s.join('Driver'))!
  const car = s.create('car', p.x + 9, 0.74, p.z, 2, 1.48, 4.45)
  driver.ride = car.id
  const far = s.create('car', p.x + 40, 0.74, p.z, 2, 1.48, 4.45)
  const npc = s.create('npc', p.x + 5, 0.87, p.z, 0.68, 1.74, 0.68)
  s.input(p.id, { ...idle(), weapon: 4, yaw: Math.PI / 2, fire: true })
  ticks(10)
  assert.equal(p.held, ball.id)
  assert.ok(ball.x > p.x && Math.abs(ball.z - p.z) < 0.01)
  assert.equal(npc.holder, ball.id)
  assert.equal(driver.ride, car.id)
  assert.equal(car.holder, 0)
  assert.equal(far.holder, 0)
  assert.ok(ball.w > width)
  assert.equal(ball.pieces!.length, LAUNCH_PIECES)
  s.input(p.id, { ...idle(), weapon: 4, yaw: Math.PI / 2 })
  ticks(1)
  assert.ok(ball.vx > 40 && !ball.holder)
  assert.equal(driver.hp, 0)
  assert.equal(car.hp, 0)
  assert.equal(car.holder, ball.id)
})

test('rolling contact kills the shooter and protected players and only awards opposing kills', () => {
  const { s, p, charge, fire, ticks } = setup()
  const ball = charge()
  fire(false)
  const other = s.bodies.get(s.join('Rival'))!
  Object.assign(other, { x: ball.x, z: ball.z - 6, y: 0.94 })
  Object.assign(p, { x: ball.x, z: ball.z - 12 })
  assert.ok(p.immune > 0 && other.immune > 0)
  ticks(9)
  assert.equal(other.hp, 0)
  assert.equal(p.hp, 0)
  assert.equal(p.kills, 1)
  assert.deepEqual(
    s.eliminations.map((e) => [e.killer, e.victim]),
    [[p.id, other.id]],
  )
})

test('a rolling ball collects real scenery, crushes pedestrians and derails a carriage', () => {
  const { s, charge, fire } = setup()
  const ball = charge()
  fire(false)
  const width = ball.w
  const npc = s.create('npc', ball.x, 0.87, ball.z - 3, 0.68, 1.74, 0.68)
  rollBalls(s, [ball], STEP)
  assert.equal(npc.hp, 0)
  assert.equal(npc.holder, ball.id)
  assert.ok(ball.w > width)
  for (const kind of ['pine', 'palm', 'wall']) {
    const part = parts.find((q) => q.kind === kind && !q.level)!
    Object.assign(ball, { x: part.x, y: part.y, z: part.z + 1 })
    rollBalls(s, [ball], STEP)
    assert.ok(s.removed.has(part.id), kind)
    assert.ok(
      ball.pieces!.some((id) => s.bodies.get(id)!.source === part.id),
      kind,
    )
  }
  const car = s.train[1]
  Object.assign(ball, { x: car.x, y: car.y, z: car.z + 1 })
  rollBalls(s, [ball], STEP)
  assert.ok(s.derailed > s.now)
  assert.ok(!s.earth.transit.gap(s.distance))
  assert.equal(s.effects.filter((e) => e.type === 'derail').length, 1)
  assert.equal(s.stats.get(ball.owner)!.trains, 1)
  assert.ok(s.bodies.has(ball.id))
})

test('balls leave the track and its rail bridges intact but can still break road bridges', () => {
  const { s, fire, charge } = setup()
  const ball = charge()
  fire(false)
  for (const { x, z, rail, id } of bridges) {
    Object.assign(ball, { x, z, y: ball.h / 2 })
    rollBalls(s, [ball], STEP)
    assert.equal(s.earth.transit.broken.has(id), !rail)
  }
  assert.ok([...s.earth.transit.broken.keys()].every((id) => id < 0))
})

test('a fast ball clears a small cut but falls and stops inside a wide crater until Earth Rise', () => {
  const { s, fire, charge, ticks } = setup()
  const ball = charge()
  fire(false)
  s.dig({ x: ball.x, y: 0, z: -174 }, 2, ball.owner)
  s.dig({ x: ball.x, y: 0, z: -210 }, 20, ball.owner)
  ticks(15)
  assert.ok(ball.z < -176 && ball.vz < -45)
  ticks(60)
  assert.ok(ball.grounded && ball.y < 0 && Math.abs(ball.z + 210) < 20)
  assert.equal(Math.abs(ball.vz), 0)
  const { z, pitch } = ball
  ticks(30)
  assert.equal(ball.z, z)
  assert.equal(ball.pitch, pitch)
  s.earthRiseAt = s.now
  s.restore()
  assert.equal(ball.y, ball.h / 2)
})

test('rifle hits and explosions preserve cargo and its replicated size and count', () => {
  const { s, p, charge, fire, ticks } = setup()
  const ball = charge()
  const encoder = new Encoder()
  const view: SceneState = { bodies: new Map(), earth: new Earth(), removed: new Map() }
  decode(view, encoder.snapshot(s, true))
  const remote = view.bodies.get(ball.id)!
  assert.equal(remote.holder, p.id)
  assert.equal(remote.pieceCount, ball.pieces!.length)
  assert.equal(remote.pieces, undefined)
  fire(false)
  ticks(4)
  const delta = encoder.snapshot(s, false)
  assert.ok(delta.update.every(([id]) => !ball.pieces!.includes(id)))
  decode(view, delta)
  assert.equal(remote.holder, 0)
  assert.ok(dist(remote, ball) < 0.05)

  const ids = ball.pieces!.slice()
  const width = remote.w
  shoot(s, p, { ...idle(), pitch: 0 })
  s.explode({ x: ball.x, y: ball.y, z: ball.z }, 6, p.id)
  ticks(30)
  decode(view, encoder.snapshot(s, false))
  assert.deepEqual(ball.pieces, ids)
  assert.equal(remote.pieceCount, ids.length)
  assert.equal(remote.w, width)
  for (const id of ids) {
    assert.equal(s.bodies.get(id)?.holder, ball.id)
    assert.ok(!view.bodies.has(id))
  }
})

test('gravity ball trampolines respawn after destruction or a room checkpoint', () => {
  const { s, p, charge } = setup()
  const ball = charge(1)
  const id = ball.pieces![0]
  const resumed = new Simulation(s.now, s.save())
  s.leave(p.id)
  for (const room of [s, resumed]) {
    room.now += RESPAWN - 1
    room.restore()
    assert.ok(!room.bodies.has(id))
    room.now++
    room.restore()
    const pad = room.bodies.get(id)!
    assert.equal(pad?.kind, 'pad')
    assert.ok(pad.hp > 0 && !pad.holder)
    assert.equal(pad.y, ground(pad.x, pad.z) + pad.h / 2)
  }
})

test('rooms missing trampolines recover their original population once', () => {
  const s = new Simulation(1000)
  const save = s.save()
  const count = save.bodies.filter((b) => b.kind === 'pad').length
  save.bodies = save.bodies.filter((b) => b.kind !== 'pad')
  const resumed = new Simulation(s.now, save)
  const room = new Simulation(s.now, resumed.save())
  room.now += RESPAWN
  for (let i = 0; i < count; i++) room.restore()
  assert.equal([...room.bodies.values()].filter((b) => b.kind === 'pad').length, count)
  assert.equal(room.replacements.length, 0)
})

test('disconnects and room checkpoints never strand objects in a gravity ball', () => {
  const { s, p, charge } = setup()
  const ball = charge()
  const ids = ball.pieces!.slice()
  const saved = s.save()
  assert.ok(!saved.bodies.some((b) => b.kind === 'ball' || b.holder || ids.includes(b.id)))
  s.leave(p.id)
  assert.ok(!s.bodies.has(ball.id))
  for (const id of ids) assert.ok(!s.bodies.has(id))
  assert.equal(s.clouds.length, 1)
})

test('a large ball sends one breakup pose at expiry and no loose cargo on reload or clients', () => {
  const { s, fire, charge } = setup()
  const ball = charge()
  const deadline = ball.until
  assert.ok(deadline > s.now + 58_000 && deadline < s.now + 60_000)
  fire(false)
  for (let i = 0; i < 1000; i++) s.create('pad', ball.x, ball.y, ball.z, 1, 1, 1)
  rollBalls(s, [ball], STEP)
  const ids = new Set(ball.pieces!)
  assert.ok(ids.size >= LAUNCH_PIECES + 1000)
  assert.ok(ball.w > 3 * storey)
  const saved = s.save()
  const reloaded = new Simulation(s.now, saved)
  for (const id of ids) assert.ok(!reloaded.bodies.has(id))
  s.now = deadline - 1
  s.restore()
  const encoder = new Encoder()
  const view: SceneState = { bodies: new Map(), earth: new Earth(), removed: new Map() }
  const packet = encoder.snapshot(s, true)
  assert.ok(packet.create.every(([id]) => !ids.has(id)))
  assert.ok(packet.update.every((row) => !ids.has(row[0]) && row.length < 100))
  decode(view, packet)
  assert.equal(view.bodies.get(ball.id)?.pieceCount, ids.size)
  s.now++
  s.restore()
  decode(view, encoder.snapshot(s, false))
  for (const state of [s, view]) {
    assert.ok(!state.bodies.has(ball.id))
    for (const id of ids) assert.ok(!state.bodies.has(id))
    assert.equal(state.clouds!.length, 1)
    const cloud = state.clouds![0]
    assert.equal(cloud.x, ball.x)
    assert.equal(cloud.z, ball.z)
    const { y, w, pitch, yaw, vx, vy, vz } = ball
    assert.deepEqual(cloud.breakup, { y, w, pitch, yaw, vx, vy, vz })
  }
  assert.equal(encoder.snapshot(s, false).clouds, undefined)
})

test('a blast leaves a partial charge intact', () => {
  const { s, p, charge } = setup()
  const ball = charge(3)
  const ids = ball.pieces!.slice()
  s.hurt(ball, 1, p.id, 'blast')
  assert.equal(p.held, ball.id)
  assert.deepEqual(ball.pieces, ids)
  for (const id of ids) assert.equal(s.bodies.get(id)?.holder, ball.id)
})

test('a ball wider than three storeys keeps gathering vehicles, loose blocks and walls', () => {
  const { s, fire, charge } = setup()
  const ball = charge()
  fire(false)
  for (let i = 0; i < 80; i++) s.create('pad', ball.x, ball.y, ball.z, 1, 1, 1)
  rollBalls(s, [ball], STEP)
  const cargo = ball.pieces!.slice()
  const width = ball.w
  assert.ok(width > 3 * storey)
  const car = s.create('car', ball.x, ball.y, ball.z, 2, 1.48, 4.45)
  const crate = pullPart(
    s,
    parts.find((q) => q.kind === 'crate')!,
    0,
  )
  Object.assign(crate, { x: ball.x, y: ball.y, z: ball.z })
  rollBalls(s, [ball], STEP)
  assert.equal(car.holder, ball.id)
  assert.equal(crate.holder, ball.id)
  assert.ok(ball.w > width)
  const wall = parts.find((q) => q.kind === 'wall' && !q.level)!
  Object.assign(ball, { x: wall.x, y: wall.y, z: wall.z })
  rollBalls(s, [ball], STEP)
  assert.ok(s.removed.has(wall.id))
  assert.ok(ball.pieces!.some((id) => s.bodies.get(id)?.source === wall.id))
  assert.deepEqual(ball.pieces!.slice(0, cargo.length), cargo)
})

test('the gravity field and rings turn off on release', () => {
  const { charge, fire } = setup()
  const ball = charge()
  const mesh = new Group()
  const update = gravityField(mesh)
  update(STEP, ball)
  assert.ok(mesh.children.every((child) => child.visible))
  fire(false)
  update(STEP, ball)
  assert.equal(mesh.children.filter((child) => child.visible).length, 1)
})

test('rails mirror the angle and remaining travel, including both axes at corners', () => {
  const { s, fire, charge } = setup()
  const ball = charge()
  fire(false)
  const margin = ball.w / 2 + 0.18
  const north = bounds.north + margin
  Object.assign(ball, { z: north + 0.1, vx: 28.8, vz: -38.4 })
  rollBalls(s, [ball], 0.01)
  assert.ok(Math.abs(ball.z - north - 0.284) < 1e-6)
  assert.equal(ball.vx, 28.8)
  assert.equal(ball.vz, 38.4)
  assert.equal(ball.yaw, Math.atan2(28.8, -38.4))
  Object.assign(ball, { x: bounds.east - margin - 0.1, z: bounds.south - margin - 0.1 })
  rollBalls(s, [ball], 0.01)
  assert.equal(ball.vx, -28.8)
  assert.equal(ball.vz, -38.4)
  assert.equal(ball.pieces!.length, LAUNCH_PIECES)
})

test('all four rails return the same rolling ball in multiplayer snapshots', () => {
  const { s, fire, charge, ticks } = setup()
  const ball = charge()
  fire(false)
  const encoder = new Encoder()
  const view: SceneState = { bodies: new Map(), earth: new Earth(), removed: new Map() }
  decode(view, encoder.snapshot(s, true))
  const remote = view.bodies.get(ball.id)!
  for (const [axis, edge, sign] of [
    ['x', bounds.east, 1],
    ['x', bounds.west, -1],
    ['z', bounds.north, -1],
    ['z', bounds.south, 1],
  ] as const) {
    const velocity = axis === 'x' ? 'vx' : 'vz'
    Object.assign(ball, { x: -365, z: 80, vx: 0, vz: 0 })
    ball[axis] = edge - sign * (ball.w / 2 + 2)
    ball[velocity] = sign * 48
    ticks(2)
    decode(view, encoder.snapshot(s, false))
    assert.equal(view.bodies.get(ball.id), remote)
    assert.equal(remote[velocity], -sign * 48)
    const contact = remote[axis]
    ticks(2)
    decode(view, encoder.snapshot(s, false))
    assert.ok((contact - remote[axis]) * sign > 3)
    assert.ok(remote.pieceCount! >= LAUNCH_PIECES)
  }
})

test('a blast leaves collected wall panels attached', () => {
  const { s, p, fire, charge } = setup()
  const ball = charge()
  fire(false)
  const wall = parts.find((q) => q.kind === 'wall' && !q.level)!
  Object.assign(ball, { x: wall.x, y: wall.y, z: wall.z })
  rollBalls(s, [ball], STEP)
  const panel = ball.pieces!.at(-1)!
  assert.equal(s.bodies.get(panel)?.kind, 'block')
  s.explode({ x: ball.x, y: ball.y, z: ball.z }, 10, p.id)
  assert.equal(s.bodies.get(panel)?.holder, ball.id)
})

test('a sustained sweep gathers a car, pedestrian, palm and wall into the same sphere', () => {
  const { s, p, ticks } = setup()
  Object.assign(p, { x: 0.5, y: 0.94, z: 19 })
  const car = s.create('car', -4, 0.74, 16, 2, 1.48, 4.45)
  const npc = s.create('npc', -6, 0.87, 20, 0.68, 1.74, 0.68)
  s.input(p.id, { ...idle(), weapon: 4, yaw: -Math.PI / 2, pitch: 0, fire: true })
  ticks(66)
  const ball = s.bodies.get(p.held)!
  assert.equal(ball.kind, 'ball')
  assert.equal(car.holder, ball.id)
  assert.equal(npc.holder, ball.id)
  const blocks = ball.pieces!.map((id) => s.bodies.get(id)!).filter((b) => b.kind === 'block')
  for (const kind of ['wall', 'palm']) {
    const block = blocks.find((b) => parts[b.source].kind === kind)!
    assert.ok(block && s.removed.has(block.source), kind)
    assert.ok(dist(block, ball) < ball.w / 2)
  }
  s.now += 10_000
  s.restore()
  for (const block of blocks) {
    assert.ok(s.bodies.has(block.id))
    assert.ok(ball.pieces!.includes(block.id))
  }
  s.now = ball.until
  s.restore()
  assert.equal(p.held, 0)
  assert.equal(s.clouds.find((c) => c.breakup)?.breakup?.y, ball.y)
  for (const piece of [...blocks, car, npc]) assert.ok(!s.bodies.has(piece.id))
  s.now += 31_000
  s.restore()
  s.restore()
  for (const piece of [car, npc]) {
    const replacement = s.bodies.get(piece.id)!
    assert.ok(replacement.hp > 0 && !replacement.holder && dist(replacement, ball) > 25)
  }
})

function pair() {
  const { s, charge, fire, ticks } = setup()
  const first = charge()
  fire(false)
  const other = s.create('ball', first.x, first.y, first.z, first.w, first.h, first.d)
  other.until = first.until
  other.pieces = []
  for (let i = 0; i < LAUNCH_PIECES; i++) {
    const pad = s.create('pad', first.x, first.y, first.z, 1, 1, 1)
    pad.holder = other.id
    other.pieces.push(pad.id)
  }
  return { s, first, other, ticks }
}

test('balls moving together stay separate until their spherical surfaces meet', () => {
  const { s, first: a, other: b, ticks } = pair()
  b.z -= a.w + 0.2
  b.vz = a.vz
  b.vy = a.vy
  ticks(2)
  assert.ok(s.bodies.has(b.id))
  b.vz = -a.vz
  ticks(1)
  assert.ok(!s.bodies.has(b.id))
  assert.equal(a.pieces!.length, LAUNCH_PIECES * 2)
})

test('a rolling ball absorbs a held charge without leaving the player holding an absent ball', () => {
  const { s, first, other } = pair()
  const holder = s.bodies.get(s.join('Builder'))!
  other.holder = holder.id
  holder.held = other.id
  rollBalls(s, [other, first], STEP)
  assert.equal(holder.held, 0)
  assert.equal(first.holder, 0)
  assert.ok(!s.bodies.has(other.id))
  assert.equal(first.pieces!.length, 2 * LAUNCH_PIECES)
})

test('colliding balls merge all cargo once and clients see the larger ball and subsequent respawn', () => {
  const { s, first, other, ticks } = pair()
  const ids = [...first.pieces!, ...other.pieces!]
  const width = first.w
  other.vz = -first.vz
  const car = s.create('car', first.x, 0.74, first.z, 2, 1.48, 4.45)
  const encoder = new Encoder()
  const view: SceneState = { bodies: new Map(), earth: new Earth(), removed: new Map() }
  decode(view, encoder.snapshot(s, true))
  assert.ok(view.bodies.has(car.id))
  ticks(1)
  const delta = encoder.snapshot(s, false)
  assert.ok(delta.gone.includes(car.id))
  decode(view, delta)
  assert.ok(!view.bodies.has(car.id))
  assert.equal(car.holder, first.id)
  assert.equal(first.vz, 0)
  assert.ok(first.w > width)
  assert.equal(first.w, 2.6 * Math.cbrt(ids.length + 1))
  assert.deepEqual(first.pieces, [...ids, car.id])
  for (const id of ids) assert.equal(s.bodies.get(id)?.holder, first.id)
  assert.ok(!s.bodies.has(other.id) && !view.bodies.has(other.id))
  assert.equal(s.clouds.length, 0)
  assert.equal(view.bodies.get(first.id)?.pieceCount, ids.length + 1)
  assert.ok(view.bodies.get(first.id)!.w > width)
  assert.ok(!encoder.snapshot(s, false).gone.includes(car.id))
  s.now = car.until
  s.restore()
  decode(view, encoder.snapshot(s, false))
  assert.equal(view.bodies.get(car.id)?.holder, 0)
  assert.equal(view.bodies.get(first.id)?.pieceCount, ids.length)
})

test('damage updates send only changed parts and late joins see all missing parts', () => {
  const { s } = setup()
  const encoder = new Encoder()
  const view: SceneState = { bodies: new Map(), earth: new Earth(), removed: new Map() }
  s.removed.set(1, 9999).set(2, 9999)
  decode(view, encoder.snapshot(s, true))
  s.removed.delete(1)
  s.removed.set(3, 9999)
  const delta = encoder.snapshot(s, false)
  assert.equal(delta.removed, undefined)
  assert.deepEqual(delta.broken, [3])
  assert.deepEqual(delta.restored, [1])
  decode(view, delta)
  assert.deepEqual([...view.removed.keys()], [2, 3])
  const next = encoder.snapshot(s, false)
  assert.equal(next.broken, undefined)
  assert.equal(next.restored, undefined)
  assert.deepEqual(encoder.snapshot(s, true).removed, [2, 3])
})
