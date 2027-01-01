import { Earth } from '../src/shared/earth.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { railSamples, railHeight, railOffset, railPose, stationDistance } from '../src/shared/map.ts'
import { Simulation } from '../src/shared/simulation.ts'
import { GRIND_SPEED, idle, MOVE_SCALE, STEP, type Body, type SceneState } from '../src/shared/state.ts'
import { decode, Encoder } from '../src/shared/wire.ts'
import { grindTarget } from '../src/shared/grind.ts'
import { underground } from '../src/shared/railway.ts'
import { contextPrompt } from '../src/ui/context.ts'

// Westbound stretch with enough room to jump, accelerate and land.
const straight = railSamples.findIndex((p) => p.z === 127 && p.x < -40)
function track() {
  const s = new Simulation(1000)
  for (const b of s.bodies.values()) if (b.kind !== 'train') s.bodies.delete(b.id)
  function player(distance: number, offset = 0, reverse = false) {
    const p = s.bodies.get(s.join('Skater'))!
    const r = railPose(distance)
    p.x = r.x + offset * Math.cos(r.yaw)
    p.z = r.z + offset * Math.sin(r.yaw)
    p.y = r.y + p.h / 2
    p.grounded = true
    const input = s.inputs.get(p.id)!
    input.yaw = p.yaw = r.yaw + (reverse ? Math.PI : 0)
    return { p, input }
  }
  return { s, player }
}

function onRail(p: Body, distance: number, offset: number) {
  const r = railPose(distance)
  assert.ok(p.grind)
  assert.ok(Math.abs(p.x - r.x - offset * Math.cos(r.yaw)) < 0.01)
  assert.ok(Math.abs(p.z - r.z - offset * Math.sin(r.yaw)) < 0.01)
  assert.ok(Math.abs(p.y - p.h / 2 - r.y - railHeight - offset * Math.tan(r.roll)) < 0.01)
  assert.ok(Math.abs(Math.hypot(p.vx, p.vz) - GRIND_SPEED) < 0.01)
}

test('jump onto the track, grab the nearer rail and stay locked until a fresh jump', () => {
  const { s, player } = track()
  const { p, input } = player(straight, -railOffset)
  input.jump = true
  s.step()
  assert.ok(!p.grind && p.vy > 0)
  assert.equal(contextPrompt(s, p).prompt, 'Grind track')
  input.use = true
  s.step()
  assert.ok(GRIND_SPEED > 2 * MOVE_SCALE * 11, 'more than twice sprint speed')
  onRail(p, straight + GRIND_SPEED * STEP, -railOffset)
  assert.equal(contextPrompt(s, p).prompt, '')
  Object.assign(input, { yaw: 0, strafe: 1, move: -1, use: true, sprint: true })
  for (let i = 0; i < 29; i++) s.step()
  onRail(p, straight + GRIND_SPEED, -railOffset)
  input.jump = true
  s.step()
  assert.ok(!p.grind && !p.grounded && p.vy > 0 && p.vx < -30)
  s.step()
  assert.ok(!p.grind && p.y > p.h / 2 + railHeight)
})

test('grinding follows a subway slope, the loop seam and a bend in reverse', () => {
  const { s, player } = track()
  const { p, input } = player(70, railOffset, true)
  input.use = input.jump = true
  for (let tick = 1; tick <= 80; tick++) {
    s.step()
    onRail(p, 70 - tick * GRIND_SPEED * STEP, railOffset)
  }
})

test('jumping off uphill clears the rising track on the subway exit', () => {
  const { s, player } = track()
  const { p, input } = player(34, railOffset, true)
  input.use = true
  s.step()
  assert.ok(p.grind && p.vy > 15)
  input.jump = true
  for (let i = 0; i < 4; i++) s.step()
  assert.ok(!p.grind && !p.grounded && p.vy > 0)
})

test('the hand action distinguishes the track from streets above it and the platform', () => {
  const { s, player } = track()
  const { p, input } = player(stationDistance)
  const railY = p.y
  p.y = p.h / 2
  assert.equal(contextPrompt(s, p).prompt, '')
  input.use = true
  s.step()
  assert.ok(!p.grind)
  p.y = railY + 1
  p.z += 3
  assert.equal(contextPrompt(s, p).prompt, '')
  p.z -= 3
  p.y = railY
  input.use = true
  s.step()
  onRail(p, stationDistance + GRIND_SPEED * STEP, railOffset)
})

test('head-on players crossing between ticks both fly off, in either join order', () => {
  for (const reverse of [false, true]) {
    const { s, player } = track()
    const a = player(reverse ? straight + 2 : straight, railOffset, reverse)
    const b = player(reverse ? straight : straight + 2, railOffset, !reverse)
    a.input.use = b.input.use = true
    s.step()
    for (const { p } of [a, b]) {
      assert.ok(!p.grind && !p.grounded && p.vy > 0)
      assert.equal(p.hp, 100)
    }
    assert.ok(a.p.vz * b.p.vz < 0)
    for (let i = 0; i < 10; i++) s.step()
    assert.ok(Math.abs(a.p.z - b.p.z) > 5)
  }
})

test('a player standing between the rails also gets launched by a grinding player', () => {
  const { s, player } = track()
  const walker = player(straight + 4)
  const rider = player(straight, -railOffset)
  rider.input.use = true
  for (let i = 0; i < 3; i++) s.step()
  assert.ok(!rider.p.grind && rider.p.vy > 0 && walker.p.vy > 0)
  assert.ok(rider.p.vz * walker.p.vz < 0)
})

test('a thin object between ticks stops a grind, while adjacent objects stay clear', () => {
  const { s, player } = track()
  const { p, input } = player(straight, railOffset)
  const block = s.create('block', p.x - 2.1, 0.35, p.z, 0.08, 0.7, 0.8)
  block.until = s.now + 5000
  s.create('pad', p.x - 1, 0.21, p.z + 3, 2.8, 0.42, 2.8)
  input.use = true
  s.step()
  assert.ok(p.grind && !p.held)
  s.step()
  assert.ok(!p.grind && p.vy > 0 && Math.abs(p.vz) > 10)
  assert.ok(p.x > block.x)
})

test('a trampoline or parked car on the track knocks a grinder off without being picked up or entered', () => {
  for (const kind of ['pad', 'car'] as const) {
    const { s, player } = track()
    const { p, input } = player(straight)
    if (kind === 'pad') s.create(kind, p.x - 4, 0.21, p.z, 2.8, 0.42, 2.8)
    else s.create(kind, p.x - 4, 0.74, p.z, 2, 1.48, 4.45)
    input.use = true
    s.step()
    assert.ok(p.grind && !p.held && !p.ride)
    s.step()
    assert.ok(!p.grind && !p.grounded && p.vy > 0 && Math.abs(p.vz) > 10)
  }
})

test('a grinding collision with the engine throws the player clear instead of boarding', () => {
  const { s, player } = track()
  const { p, input } = player(s.distance + 11, railOffset, true)
  input.use = true
  s.step()
  assert.ok(p.grind && !p.ride)
  for (let i = 0; i < 9; i++) s.step()
  assert.ok(!p.grind && !p.ride && p.vy > 0)
  assert.ok(Math.abs(p.z - s.train[0].z) > 3)
})

test('full and incremental snapshots follow grinding, jumping, respawn and death', () => {
  const { s, player } = track()
  const { p, input } = player(straight)
  const encoder = new Encoder()
  const scene: SceneState = { bodies: new Map(), removed: new Map(), earth: new Earth() }
  function sync(full = false) {
    decode(scene, JSON.parse(JSON.stringify(encoder.snapshot(s, full))))
    return scene.bodies.get(p.id)!
  }
  input.use = true
  s.step()
  const remote = sync(true)
  assert.equal(remote.grind?.side, 1)
  assert.equal(remote.grind?.direction, 1)
  assert.equal(remote.hook, undefined)
  s.step()
  onRail(sync(), straight + 2 * GRIND_SPEED * STEP, railOffset)
  input.jump = true
  s.step()
  assert.equal(sync().grind, undefined)
  input.use = true
  s.step()
  assert.ok(sync().grind)
  s.input(p.id, { ...idle(), respawn: true })
  s.step()
  assert.equal(sync().grind, undefined)
  const second = player(straight + 10)
  second.input.use = true
  s.step()
  assert.ok(second.p.grind)
  second.p.immune = 0
  s.hurt(second.p, 100, p.id)
  assert.equal(second.p.grind, undefined)
})

test('grabbing either rail at the overpass stays on the player’s level', () => {
  const { player } = track()
  const surface = railSamples.findIndex(
    (p) => p.y === 0 && railSamples.some((q) => q.y < -10 && Math.hypot(q.x - p.x, q.z - p.z) < 0.8),
  )
  assert.ok(surface >= 0)
  const { p } = player(surface)
  const top = grindTarget(p)!
  assert.ok(!underground(top.distance))
  p.y -= 12
  const bottom = grindTarget(p)!
  assert.ok(underground(bottom.distance))
})
