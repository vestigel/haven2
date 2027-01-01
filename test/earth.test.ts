import assert from 'node:assert/strict'
import test from 'node:test'
import { Earth, EARTH_RISE_MS, underwater } from '../src/shared/earth.ts'
import { fireEyes } from '../src/shared/laserEyes.ts'
import { bridges, ground, riverCenter, riverLevel, surface, wadingFloor } from '../src/shared/map.ts'
import { integrate } from '../src/shared/physics.ts'
import { Simulation } from '../src/shared/simulation.ts'
import { camera, idle, parseInput, STEP, type SceneState } from '../src/shared/state.ts'
import { line } from '../src/shared/subway.ts'
import { shoot, trace } from '../src/shared/weapons.ts'
import { decode, Encoder } from '../src/shared/wire.ts'

const x = 1,
  z = 41

function room() {
  const s = new Simulation(1000)
  for (const b of s.bodies.values()) if (b.kind !== 'train') s.bodies.delete(b.id)
  const p = s.bodies.get(s.join('Miner'))!
  Object.assign(p, { x, z, y: p.h / 2, grounded: true })
  return { s, p }
}

test('laser eyes bore down, sideways, diagonally and up without removing the whole street', () => {
  const { s, p } = room()
  const eyes = { owner: p.id, target: p.id, kind: 'eyes' as const, until: s.now + 30000 }
  for (const sign of [-1, 1])
    assert.equal(parseInput({ pitch: (sign * Math.PI) / 2 })!.pitch, (sign * Math.PI) / 2)
  fireEyes(s, p, eyes, { x: 0, y: -1, z: 0 })
  const bottom = ground(x, z, s.earth)
  assert.ok(bottom < -10)
  p.y = bottom + p.h / 2
  fireEyes(s, p, eyes, { x: 0, y: 0, z: -1 })
  const side = { x, y: p.y, z: z - 8 }
  assert.ok(s.earth.covered(side))
  assert.equal(ground(x, side.z, s.earth), 0)
  const down = -Math.SQRT1_2
  fireEyes(s, p, eyes, { x: 0, y: down, z: down })
  assert.ok(surface(x, side.z, s.earth, p.y - 7) < bottom - 5)
  Object.assign(p, side)
  fireEyes(s, p, eyes, { x: 0, y: 1, z: 0 })
  assert.ok(!s.earth.covered(side))
  assert.ok(ground(x, side.z, s.earth) < p.y)
})

test('a walker, camera and aim ray stay inside a tunnel below an intact road', () => {
  const { s, p } = room()
  for (let i = 0; i < 14; i += 2) s.dig({ x, y: -10, z: z - i }, 3, p.id)
  assert.equal(ground(x, z, s.earth), 0)
  Object.assign(p, { y: -13 + p.h / 2 })
  const input = s.inputs.get(p.id)!
  input.move = 1
  for (let i = 0; i < 70; i++) s.player(p, input, STEP)
  assert.ok(p.z < z - 10 && p.z > z - 15 && p.y < -7)
  assert.ok(s.earth.covered(camera(s, p, 0, -1.5).eye))
  const hit = trace(s, p, p, { x: 0, y: 1, z: 0 }, 30)
  assert.ok(hit.point.y < -6)
  p.vy = 35
  for (let i = 0; i < 10; i++) integrate(p, s, STEP, () => false)
  assert.ok(p.y + p.h / 2 <= -7)
  assert.ok(s.earth.covered(p))
})

test('rockets break a tunnel wall and a pipe bomb sticks to its ceiling until detonated', () => {
  const { s, p } = room()
  s.dig({ x, y: -14, z }, 4, p.id)
  const rocket = s.create('rocket', x, -14, z, 0.22, 0.22, 0.22)
  Object.assign(rocket, { owner: p.id, until: s.now + 3200, vz: -53 })
  for (let i = 0; i < 5; i++) s.step()
  assert.ok(!s.bodies.has(rocket.id))
  assert.equal(ground(x, z - 6, s.earth), 0)
  assert.ok(s.earth.covered({ x, y: -14, z: z - 6 }))
  const bomb = s.create('bomb', x, -14, z, 0.22, 0.22, 0.22)
  Object.assign(bomb, { owner: p.id, vy: 21 })
  for (let i = 0; i < 12; i++) s.step()
  assert.equal(bomb.vy, 0)
  const before = s.earth.passage(x, z, bomb.y)!.ceiling
  assert.ok(Math.abs(before - bomb.y - bomb.h / 2) < 1e-6)
  s.clearBombs(p.id, true)
  assert.ok(s.earth.passage(x, z, bomb.y)!.ceiling > before)
  assert.equal(ground(x, z, s.earth), 0)
})

test('a bomb thrown from just under a low roof sticks inside the tunnel', () => {
  const { s, p } = room()
  s.dig({ x, y: -10, z }, 3, p.id)
  p.y = -7 - p.h / 2
  shoot(s, p, { ...idle(), weapon: 3, pitch: Math.PI / 2 })
  const bomb = [...s.bodies.values()].find((b) => b.kind === 'bomb')!
  for (let i = 0; i < 5; i++) integrate(bomb, s, STEP, () => false)
  assert.equal(bomb.vy, 0)
  assert.equal(bomb.y, -7 - bomb.h / 2)
})

test('opening the riverbed below a bridge leaves the deck dry and solid', () => {
  const { s, p } = room()
  const { x, z } = bridges[0]
  Object.assign(p, { x, z })
  s.dig({ x, y: -7, z }, 5, p.id)
  assert.ok(underwater(s.earth, { x, y: -9, z }))
  for (let i = 0; i < 5; i++) integrate(p, s, STEP, () => false)
  assert.equal(p.y, p.h / 2)
})

test('river water reaches a second shaft through a submerged tunnel but leaves a separate level dry', () => {
  const earth = new Earth()
  const x = -389,
    z = Math.floor(riverCenter(x) / 2) * 2 + 1
  for (let i = 0; i <= 48; i += 2) earth.dig({ x, y: -14, z: z + i }, 3)
  const far = { x, y: -14, z: z + 48 }
  earth.dig({ ...far, y: -6 }, 7)
  const lower = { ...far, y: -26 }
  earth.dig(lower, 4)
  assert.ok(!underwater(earth, far))
  earth.dig({ x, y: -8, z }, 6)
  assert.ok(underwater(earth, far))
  assert.ok(!underwater(earth, lower))
  assert.equal(wadingFloor(x, far.z, earth, ground(x, far.z, earth)), riverLevel - 1)
  const middle = { x, z: z + 26, y: -14 }
  const gap = earth.passage(middle.x, middle.z, middle.y)!
  assert.ok(underwater(earth, middle))
  assert.ok(wadingFloor(x, middle.z, earth, gap.floor) + 1.88 <= gap.ceiling)
  earth.dig({ ...far, y: -20 }, 4)
  assert.ok(underwater(earth, lower))
})

test('full snapshots, deltas, late joins and checkpoints share one ten-minute rise', () => {
  const { s, p } = room()
  const encoder = new Encoder()
  const client: SceneState = { earth: new Earth(), bodies: new Map(), removed: new Map() }
  const sync = (full = false) => decode(client, JSON.parse(JSON.stringify(encoder.snapshot(s, full))))
  assert.equal(EARTH_RISE_MS, 600_000)
  const until = s.now + EARTH_RISE_MS
  s.dig({ x, y: -20, z }, 4, p.id)
  sync(true)
  assert.equal(client.earthRiseAt, until)
  assert.equal(encoder.snapshot(s, false).earth, undefined)
  s.now = until - 10
  const other = s.bodies.get(s.join('Late'))!
  s.dig({ x, y: 0, z }, 4, other.id)
  s.dig({ x: x + 12, y: 0, z }, 8, other.id)
  sync()
  assert.deepEqual(client.earth.columns, s.earth.columns)
  const lateClient: SceneState = { earth: new Earth(), bodies: new Map(), removed: new Map() }
  decode(lateClient, encoder.snapshot(s, true))
  assert.deepEqual(lateClient.earth.columns, client.earth.columns)
  assert.equal(lateClient.earthRiseAt, until)
  assert.equal(client.earthRiseAt, until)
  Object.assign(p, { x, y: -20, z })
  Object.assign(other, { x: x + 12, y: -6, z })
  const saved = s.save()
  const loaded = new Simulation(s.now, saved)
  assert.deepEqual(loaded.earth.columns, s.earth.columns)
  assert.equal(loaded.earthRiseAt, until)
  s.restore()
  assert.equal(p.hp, 100)
  s.now = until
  s.restore()
  sync()
  assert.equal(client.earth.columns.size, 0)
  assert.equal(client.earthRiseAt, until + EARTH_RISE_MS)
  assert.equal(p.hp, 0)
  assert.equal(s.stats.get(p.id)!.deaths, 1)
  assert.equal(other.kills, 0)
  assert.equal(other.hp, 100)
  assert.equal(other.y, other.h / 2)
  const late = new Simulation(until + EARTH_RISE_MS * 3 + 1, saved)
  assert.equal(late.earth.columns.size, 0)
  assert.equal(late.earthRiseAt, until + EARTH_RISE_MS * 4)
})

test('digging over the subway leaves its protected floor and occupants alone', () => {
  const { s, p } = room()
  Object.assign(p, { x: -162, y: line.bed + p.h / 2, z: line.z })
  s.dig({ x: p.x, y: 0, z: p.z }, 12, p.id)
  assert.equal(surface(p.x, p.z, s.earth, p.y), line.bed)
  s.now = s.earthRiseAt
  s.restore()
  assert.equal(p.hp, 100)
  assert.equal(p.y, line.bed + p.h / 2)
})
