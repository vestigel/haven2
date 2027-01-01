import { Earth } from '../src/shared/earth.ts'
import { cloudPart, cloudTop, skyClouds } from '../src/shared/sky.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { grappleTarget } from '../src/shared/grapple.ts'
import { buildingParts, ladders, parts } from '../src/shared/map.ts'
import { dist, position } from '../src/shared/math.ts'
import { Simulation } from '../src/shared/simulation.ts'
import { GRAPPLE, idle, STEP, type Hook, type Input, type SceneState } from '../src/shared/state.ts'
import { decode, Encoder } from '../src/shared/wire.ts'

const cast = { ...idle(), weapon: GRAPPLE, yaw: -0.405, pitch: 0.38, fire: true }
const sky = { ...cast, yaw: Math.PI / 2, pitch: 1.1 }

function edge(hook?: Hook) {
  assert.ok(hook?.kind === 'edge')
  return hook
}

function street() {
  const s = new Simulation(1000)
  const p = s.bodies.get(s.join('Pilot'))!
  // Keep the real Ocean Drive buildings, without passing traffic.
  s.bodies.clear()
  s.bodies.set(p.id, p)
  Object.assign(p, { x: -1, z: 17, y: p.h / 2, grounded: true })
  function ticks(n: number, input?: Input) {
    if (input) s.input(p.id, { ...input })
    for (let j = 0; j < n; j++) {
      s.now += STEP * 1000
      s.player(p, s.inputs.get(p.id)!, STEP)
    }
  }
  return { s, p, ticks }
}

test('aim assist snaps a near miss to the visible roof rim and skips missing or blocked edges', () => {
  const { s, p } = street()
  Object.assign(p, { x: 1, z: 3 })
  const aim = (pitch = 0.86) => grappleTarget(s, p, -Math.PI / 2, pitch)
  const hook = edge(aim())
  const tile = parts[hook.part]
  assert.equal(tile.kind, 'roof')
  assert.equal(tile.building, 0)
  assert.equal(hook.x, -13)
  assert.equal(hook.y, tile.y + tile.h / 2)
  assert.ok(Math.abs(hook.z - tile.z) < tile.d / 2, 'snap anywhere along the edge')
  assert.equal(aim(1)?.kind, 'zipline', 'aiming higher clears the roof lock')
  const wall = aim(0.05)
  assert.ok(wall?.kind === 'zipline' && wall.x > hook.x, 'a distant edge cannot steal a wall shot')
  s.removed.set(tile.id, 5000)
  const next = aim()
  assert.ok(next?.kind === 'zipline' || (next?.kind === 'edge' && next.part !== tile.id))
  for (const part of buildingParts[0]) s.removed.set(part.id, 5000)
  assert.equal(aim()?.kind, 'zipline')
  s.removed.clear()
  s.create('block', -6, 10, 3, 1, 30, 36)
  const blocked = aim()
  assert.ok(blocked?.kind === 'zipline' && blocked.x > -5.5)
})

test('a head-on cast near the rim carries the player up past the roof instead of stopping on the wall', () => {
  const { p, ticks } = street()
  Object.assign(p, { x: 1, z: 3 })
  ticks(1, { ...cast, yaw: -Math.PI / 2, pitch: 0.72 })
  const height = edge(p.hook).y
  ticks(45)
  assert.ok(p.hook && !p.grounded)
  assert.ok(p.y > height && p.vy > 0)
})

test('a fixed pivot turns a dive into an upswing, then a release carries speed to the next building', () => {
  const { s, p, ticks } = street()
  ticks(1, cast)
  const pivot = position(p.hook!)
  const first = parts[edge(p.hook).part].building
  ticks(35)
  assert.ok(!p.grounded && p.vy < 0)
  ticks(9)
  assert.deepEqual(position(p.hook!), pivot)
  assert.ok(p.vy > 0)
  assert.ok(Math.abs(dist(p, pivot) - p.hook!.length) < 0.05)
  const { vx, vz } = p
  ticks(1, { ...cast, fire: false })
  assert.equal(p.hook, undefined)
  assert.equal(p.vx, vx)
  assert.equal(p.vz, vz)
  assert.ok(p.vy > 0 && !p.grounded)
  assert.equal(p.grappleReadyAt, 0)
  ticks(1, { ...cast, yaw: -0.3, pitch: 0.1 })
  assert.notEqual(parts[edge(p.hook).part].building, first)
  ticks(10)
  ticks(1, { ...cast, weapon: 1 })
  assert.equal(p.hook, undefined)
  assert.ok(!p.grounded)
  assert.ok(s.effects.some((e) => e.type === 'shot' && e.sound === 'rifle'))
})

test('releasing fire leaves the zipline with momentum and allows light midair steering', () => {
  const { p, ticks } = street()
  ticks(12, sky)
  assert.equal(p.hook?.kind, 'zipline')
  const { x, y, vx, z } = p
  assert.ok(vx > 10 && p.vy > 0)
  ticks(1, { ...sky, fire: false })
  assert.equal(p.hook, undefined)
  assert.ok(p.grappleFlight && !p.grounded && p.y < y && p.x > x)
  assert.ok(p.vx > vx * 0.95 && p.vx < vx)
  const released = p.vx
  const beforeSteering = p.vz
  ticks(6, { ...sky, fire: false, strafe: 1 })
  assert.ok(p.vx < released && p.vx > released * 0.8)
  assert.ok(p.z > z && p.vz > beforeSteering + 1 && p.vz < beforeSteering + 3)
  assert.equal(p.grappleReadyAt, 0)
})

test('holding fire carries speed past the fixed ring and starts cooldown only on landing', () => {
  const { s, p, ticks } = street()
  const target = grappleTarget(s, p, sky.yaw, sky.pitch)
  assert.ok(target?.kind === 'zipline' && target.y > 40)
  ticks(1, sky)
  assert.deepEqual(p.hook, target)
  ticks(8, { ...sky, yaw: 0, pitch: -1, strafe: 1 })
  assert.deepEqual(position(p.hook!), position(target))
  assert.ok(p.y > 8 && p.vy > 0 && !p.grounded)
  const riding = p.vx
  for (let j = 0; p.hook && j < 70; j++) ticks(1)
  assert.equal(p.hook, undefined)
  assert.ok(dist(p, target) < 0.05 && p.grappleFlight)
  assert.equal(p.grappleReadyAt, 0)
  const exit = p.vx
  assert.ok(exit > riding * 0.9 && exit < riding * 1.1)
  ticks(4, sky)
  assert.ok(p.y < target.y && p.vy < 0 && p.x > target.x)
  assert.ok(p.vx < exit && p.vx > exit * 0.9)
  for (let j = 0; !p.grounded && j < 120; j++) ticks(1)
  assert.ok(p.grounded && !p.grappleFlight)
  assert.equal(p.grappleReadyAt, s.now + 5000)
  ticks(1, { ...sky, fire: false })
  ticks(1, sky)
  assert.equal(p.hook, undefined)
  assert.equal(s.stats.get(p.id)!.grappleShots, 1)
})

test('aiming down pulls the player off the launch roof and releases above the street', () => {
  const { s, p, ticks } = street()
  Object.assign(p, { x: -14, y: ladders[0].top + p.h / 2, z: 3 })
  ticks(1, { ...sky, pitch: -1 })
  const target = p.hook
  assert.ok(target?.kind === 'zipline' && target.y > p.h / 2 && target.y < 3)
  ticks(5)
  assert.ok(p.hook && !p.grounded && p.x > -13 && p.vy < -20)
  for (let j = 0; p.hook && j < 25; j++) ticks(1)
  assert.equal(p.hook, undefined)
  assert.ok(dist(p, target) < 0.05 && !p.grounded)
  ticks(15)
  assert.ok(p.grounded && p.grappleReadyAt > s.now)
  assert.equal(s.stats.get(p.id)!.grappleShots, 1, 'holding fire cannot start a second line')
})

test('zipline snapshots distinguish a free end from an edge or rail and clear it on weapon switch', () => {
  const { s, p, ticks } = street()
  const encoder = new Encoder()
  const scene: SceneState = { bodies: new Map(), earth: new Earth(), removed: new Map() }
  ticks(5, sky)
  decode(scene, JSON.parse(JSON.stringify(encoder.snapshot(s, true))))
  const remote = scene.bodies.get(p.id)!
  assert.equal(remote.grind, undefined)
  assert.ok(remote.hook?.kind === 'zipline' && dist(remote.hook, p.hook!) < 0.01)
  assert.ok(Math.abs(remote.hook.length - dist(remote, remote.hook)) < 0.03)
  ticks(1, idle())
  decode(scene, JSON.parse(JSON.stringify(encoder.snapshot(s, false))))
  assert.equal(remote.hook, undefined)
  assert.ok(remote.grappleFlight && !remote.grounded)
})

test('point-blank shots are free and only landing starts the five-second grapple cooldown', () => {
  const { s, p, ticks } = street()
  ticks(1, { ...sky, pitch: -1.2 })
  assert.equal(p.hook, undefined)
  assert.equal(p.grappleReadyAt, 0)
  assert.equal(s.stats.get(p.id)!.grappleShots, 0)
  ticks(1, idle())
  ticks(6, cast)
  assert.equal(s.stats.get(p.id)!.grappleShots, 1)
  assert.ok(p.hook)
  ticks(1, { ...cast, fire: false })
  ticks(1, { ...idle(), fire: true })
  assert.ok(!p.grounded && s.effects.some((e) => e.type === 'shot'))
  ticks(1, idle())
  for (let j = 0; !p.grounded && j < 150; j++) ticks(1)
  assert.ok(p.grounded)
  const readyAt = s.now + 5000
  assert.equal(p.grappleReadyAt, readyAt)
  assert.equal(p.grappleFlight, false)
  Object.assign(p, { x: -1, z: 17, y: p.h / 2, vx: 0, vz: 0 })
  s.now = readyAt - 1
  s.input(p.id, { ...cast })
  s.player(p, s.inputs.get(p.id)!, STEP)
  assert.equal(p.hook, undefined)
  s.input(p.id, idle())
  s.input(p.id, { ...cast })
  s.now = readyAt
  s.player(p, s.inputs.get(p.id)!, STEP)
  assert.ok(p.hook)
})

test('snapshots follow attachment, loss of the supporting panel and landing', () => {
  const { s, p, ticks } = street()
  const encoder = new Encoder()
  const scene: SceneState = { bodies: new Map(), earth: new Earth(), removed: new Map() }
  function sync(full = false) {
    decode(scene, JSON.parse(JSON.stringify(encoder.snapshot(s, full))))
    return scene.bodies.get(p.id)!
  }
  ticks(8, cast)
  const remote = sync(true)
  assert.equal(remote.weapon, GRAPPLE)
  assert.equal(edge(remote.hook).part, edge(p.hook).part)
  assert.ok(dist(remote.hook!, p.hook!) < 0.01)
  s.breakPart(parts[edge(p.hook).part], 'blast')
  ticks(1)
  assert.equal(sync().hook, undefined)
  assert.ok(remote.grappleFlight && !remote.grounded)
  ticks(100)
  assert.ok(sync().grappleReadyAt > s.now)
  assert.equal(remote.grappleFlight, false)
  ticks(1, { ...idle(), respawn: true })
  assert.equal(sync().grappleReadyAt, 0)
})

test('a cloud rim supports a replicated swing within 60 meters and leaves longer shots as ziplines', () => {
  const { s, p, ticks } = street()
  const cloud = skyClouds
    .filter((c) => c.x > -410 && c.x < 0 && c.z > -350 && c.z < 110)
    .reduce((a, b) => (a.y + a.h / 2 > b.y + b.h / 2 ? a : b))
  const top = cloud.y + cloud.h / 2
  const z = cloud.z + cloud.r * cloudTop
  Object.assign(p, { x: cloud.x - 1.05, y: top + 61, z: z + 30, grounded: false })
  const pitch = -Math.atan2(62.59, 30)
  assert.equal(grappleTarget(s, p, 0, pitch)?.kind, 'zipline')
  p.y = top + 48
  ticks(3, { ...cast, yaw: 0, pitch: -Math.atan2(49.59, 30) })
  const hook = edge(p.hook)
  assert.equal(hook.part, cloudPart)
  assert.ok(Math.abs(hook.y - top) < 0.01)
  assert.ok(hook.length <= 60 && Number.isFinite(p.vy))
  const scene: SceneState = { bodies: new Map(), earth: new Earth(), removed: new Map() }
  decode(scene, new Encoder().snapshot(s, true))
  assert.equal(edge(scene.bodies.get(p.id)?.hook).part, cloudPart)
})
