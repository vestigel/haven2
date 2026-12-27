import assert from 'node:assert/strict'
import test from 'node:test'
import { LAUNCH_PIECES, MAX_BALL_PIECES, pullPart, rollBall } from '../src/shared/gravity.ts'
import { Simulation } from '../src/shared/simulation.ts'
import { idle, STEP, type SceneState } from '../src/shared/state.ts'
import { bounds, parts, storey } from '../src/shared/map.ts'
import { dist } from '../src/shared/math.ts'
import { shoot } from '../src/shared/weapons.ts'
import { Group } from 'three'
import { gravityField } from '../src/render/gravity.ts'
import { decode, Encoder } from '../src/shared/wire.ts'

// Open, level ground west of the city. Keep the train and the real map.
function setup() {
  const s = new Simulation(1000)
  const p = s.bodies.get(s.join('Pilot'))!
  for (const b of s.bodies.values()) if (b !== p && b.kind !== 'train') s.bodies.delete(b.id)
  Object.assign(p, { x: -365, y: 0.94, z: 80 })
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

test('a rolling ball sheds a real piece without immediately collecting it again', () => {
  const { s, p, ticks, fire, charge } = setup()
  const ball = charge()
  const width = ball.w
  const last = s.bodies.get(ball.pieces!.at(-1)!)!
  fire(false)
  assert.equal(p.held, 0)
  assert.equal(ball.holder, 0)
  ticks(30)
  assert.ok(p.z - ball.z > 48)
  assert.equal(last.holder, 0)
  assert.ok(s.bodies.has(last.id) && last.z > ball.z)
  assert.equal(ball.pieces!.length, LAUNCH_PIECES - 1)
  assert.ok(ball.w < width)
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
})

test('partial charges follow aim, ignore occupied and distant cars and can be topped up', () => {
  const { s, p, fire, ticks, charge } = setup()
  const ball = charge(LAUNCH_PIECES - 1)
  fire(false)
  const width = ball.w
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
  rollBall(s, ball, STEP)
  assert.equal(npc.hp, 0)
  assert.equal(npc.holder, ball.id)
  assert.ok(ball.w > width)
  for (const kind of ['pine', 'palm', 'wall']) {
    const part = parts.find((q) => q.kind === kind && !q.level)!
    Object.assign(ball, { x: part.x, y: part.y, z: part.z + 1 })
    rollBall(s, ball, STEP)
    assert.ok(s.removed.has(part.id), kind)
    assert.ok(
      ball.pieces!.some((id) => s.bodies.get(id)!.source === part.id),
      kind,
    )
  }
  const car = s.train[1]
  Object.assign(ball, { x: car.x, y: car.y, z: car.z + 1 })
  rollBall(s, ball, STEP)
  assert.ok(s.derailed > s.now)
  assert.equal(s.effects.filter((e) => e.type === 'derail').length, 1)
  assert.ok(s.bodies.has(ball.id))
})

test('rifle hits and explosions knock off cargo, and only moving balls replicate new transforms', () => {
  const { s, p, charge, fire, ticks } = setup()
  const ball = charge()
  const encoder = new Encoder()
  const view: SceneState = { bodies: new Map(), craters: [], removed: new Map() }
  decode(view, encoder.snapshot(s, true))
  const remote = view.bodies.get(ball.id)!
  assert.equal(remote.holder, p.id)
  assert.deepEqual(remote.pieces, ball.pieces)
  fire(false)
  ticks(4)
  const delta = encoder.snapshot(s, false)
  assert.ok(delta.update.every(([id]) => !ball.pieces!.includes(id)))
  decode(view, delta)
  assert.equal(remote.holder, 0)
  for (const id of remote.pieces!) assert.ok(dist(view.bodies.get(id)!, s.bodies.get(id)!) < 0.05)

  const width = ball.w
  const piece = ball.pieces!.at(-1)!
  shoot(s, p, { ...idle(), pitch: 0 })
  decode(view, encoder.snapshot(s, false))
  assert.equal(view.bodies.get(piece)!.holder, 0)
  assert.ok(remote.w < width && remote.w === remote.d && remote.w === remote.h)
  assert.equal(remote.pieces!.length, LAUNCH_PIECES - 1)
  for (const id of remote.pieces!) assert.ok(dist(view.bodies.get(id)!, s.bodies.get(id)!) < 0.05)
  s.explode({ x: ball.x, y: ball.y, z: ball.z }, 6, p.id)
  assert.equal(ball.pieces!.length, LAUNCH_PIECES - 4)
  ticks(30)
  decode(view, encoder.snapshot(s, false))
  assert.ok(!view.bodies.has(ball.id))
  assert.ok(![...view.bodies.values()].some((b) => b.holder === ball.id))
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

test('a large ball expires one minute from formation with no loose cargo on reload or clients', () => {
  const { s, fire, charge } = setup()
  const ball = charge()
  const deadline = ball.until
  assert.ok(deadline > s.now + 58_000 && deadline < s.now + 60_000)
  fire(false)
  for (let i = 0; i < 1000; i++) s.create('pad', ball.x, ball.y, ball.z, 1, 1, 1)
  rollBall(s, ball, STEP)
  const ids = new Set(ball.pieces!)
  assert.equal(ids.size, MAX_BALL_PIECES)
  assert.equal(ball.w, 3 * storey)
  assert.equal([...s.bodies.values()].filter((b) => b.kind === 'pad').length, ids.size)
  const saved = s.save()
  const reloaded = new Simulation(s.now, saved)
  for (const id of ids) assert.ok(!reloaded.bodies.has(id))
  s.now = deadline - 1
  s.restore()
  const encoder = new Encoder()
  const view: SceneState = { bodies: new Map(), craters: [], removed: new Map() }
  decode(view, encoder.snapshot(s, true))
  assert.equal(view.bodies.get(ball.id)?.pieces?.length, ids.size)
  s.now++
  s.restore()
  decode(view, encoder.snapshot(s, false))
  for (const state of [s, view]) {
    assert.ok(!state.bodies.has(ball.id))
    for (const id of ids) assert.ok(!state.bodies.has(id))
    assert.equal(state.clouds!.length, 1)
    assert.equal(state.clouds![0].x, ball.x)
  }
})

test('a lethal hit destroys the remaining charge instead of ejecting it', () => {
  const { s, p, charge } = setup()
  const ball = charge(3)
  const ids = ball.pieces!.slice()
  s.hurt(ball, 1, p.id, 'blast')
  assert.equal(p.held, 0)
  assert.ok(!s.bodies.has(ball.id))
  for (const id of ids) assert.ok(!s.bodies.has(id))
  assert.equal(s.clouds.length, 1)
})

test('a full ball destroys new contacts without creating loose pieces or replacing cargo', () => {
  const { s, fire, charge } = setup()
  const ball = charge()
  fire(false)
  for (let i = 0; i < 80; i++) s.create('pad', ball.x, ball.y, ball.z, 1, 1, 1)
  rollBall(s, ball, STEP)
  const cargo = ball.pieces!.slice()
  assert.equal(cargo.length, MAX_BALL_PIECES)
  const car = s.create('car', ball.x, ball.y, ball.z, 2, 1.48, 4.45)
  const crate = pullPart(
    s,
    parts.find((q) => q.kind === 'crate')!,
    0,
  )
  Object.assign(crate, { x: ball.x, y: ball.y, z: ball.z })
  rollBall(s, ball, STEP)
  assert.ok(!s.bodies.has(car.id) && !s.bodies.has(crate.id))
  assert.ok(s.replacements.some((b) => b.id === car.id))
  const wall = parts.find((q) => q.kind === 'wall' && !q.level)!
  Object.assign(ball, { x: wall.x, y: wall.y, z: wall.z })
  rollBall(s, ball, STEP)
  assert.ok(s.removed.has(wall.id))
  assert.ok(![...s.bodies.values()].some((b) => b.kind === 'block'))
  assert.deepEqual(ball.pieces, cargo)
  assert.equal(ball.w, 3 * storey)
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
  rollBall(s, ball, 0.01)
  assert.ok(Math.abs(ball.z - north - 0.284) < 1e-6)
  assert.equal(ball.vx, 28.8)
  assert.equal(ball.vz, 38.4)
  assert.equal(ball.yaw, Math.atan2(28.8, -38.4))
  Object.assign(ball, { x: bounds.east - margin - 0.1, z: bounds.south - margin - 0.1 })
  rollBall(s, ball, 0.01)
  assert.equal(ball.vx, -28.8)
  assert.equal(ball.vz, -38.4)
  assert.equal(ball.pieces!.length, LAUNCH_PIECES)
})

test('all four rails return the same rolling ball in multiplayer snapshots', () => {
  const { s, fire, charge, ticks } = setup()
  const ball = charge()
  fire(false)
  const encoder = new Encoder()
  const view: SceneState = { bodies: new Map(), craters: [], removed: new Map() }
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
    assert.ok(remote.pieces!.length >= LAUNCH_PIECES)
  }
})

test('a blast cannot destroy the panels it just knocked off the ball', () => {
  const { s, p, fire, charge } = setup()
  const ball = charge()
  fire(false)
  const wall = parts.find((q) => q.kind === 'wall' && !q.level)!
  Object.assign(ball, { x: wall.x, y: wall.y, z: wall.z })
  rollBall(s, ball, STEP)
  const panel = ball.pieces!.at(-1)!
  assert.equal(s.bodies.get(panel)?.kind, 'block')
  s.explode({ x: ball.x, y: ball.y, z: ball.z }, 10, p.id)
  assert.equal(s.bodies.get(panel)?.holder, 0)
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
  for (const piece of [...blocks, car, npc]) assert.ok(!s.bodies.has(piece.id))
  s.now += 31_000
  s.restore()
  s.restore()
  for (const piece of [car, npc]) {
    const replacement = s.bodies.get(piece.id)!
    assert.ok(replacement.hp > 0 && !replacement.holder && dist(replacement, ball) > 25)
  }
})
