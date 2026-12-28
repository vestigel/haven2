import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulation, usable } from '../src/shared/simulation.ts'
import { camera, STEP, type SceneState } from '../src/shared/state.ts'
import {
  surface,
  createTerrain,
  mapWidth,
  mapDepth,
  city,
  parts,
  buildings,
  buildingParts,
  ladders,
  roofHatches,
  storey,
  loop,
  stationDistance,
  streets,
  groves,
} from '../src/shared/map.ts'
import { entrance, line, station, tunnel } from '../src/shared/subway.ts'
import { drive, integrate } from '../src/shared/physics.ts'
import { walk } from '../src/shared/pedestrians.ts'
import { dist, position } from '../src/shared/math.ts'
import { hold, release } from '../src/shared/weapons.ts'
import { Encoder, decode } from '../src/shared/wire.ts'

function setup() {
  const s = new Simulation(10000)
  const p = s.bodies.get(s.join('Pilot'))!
  // These fixtures exercise specific geometry on Ocean Drive.
  Object.assign(p, { x: 1.6, y: 0.94, z: 12 })
  const input = s.inputs.get(p.id)!
  function ticks(n: number) {
    for (let i = 0; i < n; i++) s.step()
  }
  function bomb(x: number, y: number, z: number) {
    const b = s.create('bomb', x, y, z, 0.22, 0.22, 0.22)
    b.owner = p.id
    return b
  }
  return { s, p, input, ticks, bomb }
}

test('the street grid expands on a smaller island with stable panel IDs', () => {
  assert.deepEqual([mapWidth, mapDepth], [512, 576])
  assert.equal((city.east - city.west) * (city.south - city.north), 424 * 513)
  assert.ok(buildings.some((b) => b.x < -318))
  assert.ok(buildings.some((b) => b.z < -300))
  for (const b of buildings) {
    for (const x of [b.x - b.w / 2, b.x + b.w / 2])
      for (const z of [b.z - b.d / 2, b.z + b.d / 2]) assert.equal(surface(x, z, [], 1), b.base)
  }
  assert.equal(parts[6807].building, 34)
  assert.ok(buildings.filter((b) => b.x < -159).length >= 17)
  const { s } = setup()
  const west = [...s.bodies.values()].filter((b) => b.x < -170)
  assert.ok(west.some((b) => b.kind === 'npc'))
  assert.ok(west.some((b) => b.kind === 'car'))
  assert.equal(parts[3610].building, 16)
  assert.equal(parts[3611].building, 17)
  assert.equal([...new Simulation(s.now, s.save()).bodies.values()].length, s.bodies.size - 1)
})

test('former hill lots have buildings appended after the saved city panels', () => {
  assert.equal(parts[20677].building, 77)
  for (const [x, z] of [
    [-371, -198],
    [-212, -312],
    [-53, -312],
  ]) {
    for (const dx of [-26.5, 26.5])
      for (const dz of [-28.5, 28.5]) {
        const id = buildings.findIndex((b) => b.x === x + dx && b.z === z + dz)
        assert.ok(id >= 78)
        assert.ok(buildingParts[id].some((p) => p.kind === 'entry'))
        assert.ok(buildingParts[id].every((p) => p.id > 20677))
        assert.equal(ladders[id].top, roofHatches[id].y + 0.17)
      }
  }
})

test('a hillside lot levels the footprint and access paths at the center elevation', () => {
  const terrain = createTerrain([{ x: -212, z: -312, radius: 42, height: 12 }])
  const x = -191,
    z = -312
  const crest = terrain.height(-212, z)
  const base = terrain.foundation(x, z, 20, 12)
  assert.equal(base, 6)
  for (const dx of [-12, 0, 12])
    for (const dz of [-8, 0, 8]) assert.equal(terrain.height(x + dx, z + dz), base)
  assert.equal(terrain.height(-212, z), crest)
  assert.ok(terrain.height(x - 15, z) > base)
  assert.ok(terrain.height(x + 15, z) < base)
})

test('the taller towers keep legacy IDs and have continuous access to the new roofs', () => {
  assert.equal(parts[13462].kind, 'pine')
  const towers = buildings.flatMap((b, id) => (b.floors >= 10 ? [id] : []))
  assert.ok(towers.length >= 3)
  for (const id of towers) {
    const { floors } = buildings[id]
    assert.equal(ladders[id].top, floors * storey + 0.34)
    assert.equal(ladders[id].anchors.length, floors)
    assert.ok(Math.abs(roofHatches[id].y + 0.17 - ladders[id].top) < 1e-6)
    const panels = buildingParts[id]
    assert.ok(panels.filter((p) => p.kind === 'roof').every((p) => p.level === floors))
    for (let level = 0; level < floors; level++) {
      const row = panels.filter((p) => p.level === level)
      assert.ok(row.some((p) => p.kind === 'floor'))
      assert.equal(row.filter((p) => p.kind === 'stairs').length, 1)
    }
  }
})

test('people and acceleration scale by 50 percent, including drag-limited driving', () => {
  const { s, p, input } = setup()
  const n = [...s.bodies.values()].find((b) => b.kind === 'npc')!
  walk(n, STEP)
  assert.ok(Math.abs(Math.hypot(n.vx, n.vz) - 1.5 * (1.1 + n.style * 0.09)) < 1e-8)
  for (const sprint of [false, true]) {
    Object.assign(p, { x: 15, z: 0, y: 0.94, grounded: true, vz: 0 })
    Object.assign(input, { move: 1, sprint })
    s.player(p, input, STEP)
    assert.ok(Math.abs(p.z + STEP * 0.48 * 1.5 * (sprint ? 11 : 7)) < 1e-8)
  }
  const car = s.bodies.get(1)!
  car.yaw = 0
  car.grounded = true
  let baseline = 0
  for (let t = 0; t < 600; t++) {
    baseline += (16 - (0.15 + baseline * 0.006) * baseline) * STEP
    drive(car, 1, 0, false, STEP)
    assert.ok(Math.abs(car.vz + baseline * 1.5) < 1e-7)
  }
})

test('train stops below the grid, waits for riders and departs after reload', () => {
  const { s, p, input, ticks } = setup()
  s.distance = stationDistance - 4
  ticks(80)
  const engine = s.train[0]
  assert.equal(s.distance, stationDistance)
  for (const b of s.train) {
    assert.equal(b.y, line.bed + 2)
    assert.equal(b.vx, 0)
    assert.ok(b.x - b.d / 2 > station.west && b.x + b.d / 2 < station.east)
  }
  for (const x of streets.filter((x) => x > tunnel.west && x < tunnel.east)) {
    assert.equal(surface(x, line.z, [], 1), 0)
    assert.ok(surface(x, line.z, [], engine.y) <= -11)
  }
  Object.assign(p, { x: engine.x, z: engine.z, y: 0.94 })
  assert.notEqual(usable(s, p)?.kind, 'train')
  Object.assign(p, { z: station.edge + 2, y: station.platform + p.h / 2 })
  input.use = true
  ticks(2)
  assert.equal(p.ride, engine.id)
  const departure = s.stationUntil
  input.move = 1
  ticks(5)
  assert.equal(s.stationUntil, departure)
  assert.equal(s.distance, stationDistance)
  input.move = 0
  assert.ok(camera(s, p, Math.PI / 2, -0.3).eye.y < tunnel.ceiling)
  input.use = true
  ticks(35)
  assert.equal(p.ride, 0)
  assert.equal(p.y, station.platform + p.h / 2)
  const reload = new Simulation(s.now, s.save())
  reload.step()
  assert.equal(reload.distance, stationDistance)
  reload.step(STEP, s.stationUntil + 1000)
  assert.ok(reload.distance > stationDistance)
  s.explode({ x: engine.x, y: line.bed + 1, z: line.z }, 8, p.id)
  assert.equal(s.craters.length, 0)
})

test('cars can drive through Central Station in both directions without hitting the ramp above', () => {
  for (const dir of [-1, 1]) {
    const { s, p, input } = setup()
    s.distance = loop / 2 // Keep the train on the far side of the city.
    const car = s.bodies.get(1)!
    const start = dir > 0 ? line.west : line.east
    const exit = dir > 0 ? line.east : line.west
    Object.assign(car, { x: start, z: line.z, yaw: (dir * Math.PI) / 2, grounded: true })
    p.ride = car.id
    input.move = 1
    for (let i = 0; i < 300 && (exit - car.x) * dir > 0; i++) {
      s.step()
      assert.equal(car.hp, 150, `unexpected damage at x=${car.x}`)
      assert.ok(car.vx * dir > 0)
      if (car.x > tunnel.west && car.x < tunnel.east) assert.ok(car.y < tunnel.ceiling)
    }
    assert.ok((car.x - exit) * dir >= 0)
  }
})

test('Central Station stairs connect the street and platform in both directions', () => {
  const { s, p, input } = setup()
  Object.assign(p, { x: entrance.east + 2, z: entrance.z, grounded: true })
  for (const dir of [-1, 1]) {
    Object.assign(input, { move: 1, yaw: (dir * Math.PI) / 2 })
    for (let i = 0; i < 110; i++) s.player(p, input, STEP)
    assert.ok(p.grounded)
    assert.ok(dir < 0 ? p.x < entrance.west : p.x > entrance.east)
    assert.equal(p.y, (dir < 0 ? station.platform : 0) + p.h / 2)
  }
})

test('pipe bombs stop on impact with ground, walls, palms and pine trunks', () => {
  const { s, bomb, ticks } = setup()
  const road = bomb(0, 0.13, 18)
  road.vx = 21
  const wall = bomb(-12, 2, 11)
  wall.vx = -21
  const palm = bomb(10, 2, 17)
  palm.vx = 21
  const tree = groves[0][0]
  const pine = bomb(tree.x - 1.2, tree.y + 2 * tree.scale, tree.z)
  pine.vx = 21
  ticks(4)
  assert.ok(road.grounded && road.x < 1.5)
  assert.ok(Math.abs(wall.x + 12.89) < 0.01)
  assert.ok(Math.abs(palm.x - 10.615) < 0.01)
  assert.ok(Math.abs(pine.x - tree.x + 0.39 * tree.scale + 0.11) < 0.01)
  for (const b of [road, wall, palm, pine]) {
    const hit = position(b)
    assert.equal(Math.hypot(b.vx, b.vy, b.vz), 0)
    ticks(20)
    assert.deepEqual(position(b), hit)
  }
  const panel = parts.find(
    (p) =>
      p.kind === 'wall' && p.side === 1 && p.building === 0 && p.level === 0 && Math.abs(p.z - wall.z) < 2,
  )!
  s.breakPart(panel, 'blast')
  ticks(6)
  assert.ok(wall.y < 1.8)
})

test('bombs rotate with cars, NPCs and players and detach for a gravity grab', () => {
  for (const kind of ['car', 'npc', 'player'] as const) {
    const { s, p, bomb } = setup()
    const host =
      kind === 'player'
        ? s.bodies.get(s.join('Other'))!
        : s.create(kind, 0, 0, 0, kind === 'car' ? 2 : 0.68, 1.7, kind === 'car' ? 4.45 : 0.68)
    Object.assign(host, { x: 16, y: 2, z: 1 })
    const b = bomb(host.x + host.w / 2 + 0.25, 2, 1)
    b.vx = -21
    integrate(b, s, STEP, () => false)
    assert.equal(b.target, host.id, kind)
    Object.assign(host, { x: 19, z: 13, yaw: Math.PI / 2 })
    integrate(b, s, STEP, () => false)
    assert.ok(Math.abs(b.x - host.x) < 0.01)
    assert.ok(Math.abs(b.z - host.z - host.w / 2 - 0.11) < 0.01)
    hold(s, p, b)
    assert.equal(b.target, 0)
    release(s, p, true)
    assert.equal(b.owner, p.id)
    assert.ok(b.vz < -20)
  }
})

test('bombs ride a moving train through bends, replicate and detonate at the new position', () => {
  const { s, p, bomb, ticks } = setup()
  const train = s.train[0]
  const b = bomb(train.x, train.y, train.z + 2.2)
  b.vz = -21
  ticks(1)
  assert.equal(b.target, train.id)
  const offset = dist(b, train)
  const encoder = new Encoder()
  const view: SceneState = { bodies: new Map(), removed: new Map(), craters: [] }
  decode(view, encoder.snapshot(s, true))
  ticks(194)
  assert.ok(Math.abs(offset - dist(b, train)) < 0.01)
  decode(view, encoder.snapshot(s, false))
  const remote = view.bodies.get(b.id)!
  assert.equal(remote.target, train.id)
  assert.ok(dist(remote, b) < 0.01)
  s.clearBombs(p.id, true)
  assert.ok(s.effects.some((e) => e.type === 'blast' && dist(e, b) < 0.001))
  assert.ok(!s.bodies.has(b.id))
})

test('legacy rooms get the west fleet once and retain old damage and population', () => {
  const { s } = setup()
  const legacy = s.save()
  legacy.version = 1
  delete legacy.stationUntil
  legacy.bodies = legacy.bodies.filter(
    (b) =>
      !(b.kind === 'car' && (b.x < -170 || b.z < -100 || b.source >= 0)) &&
      !(b.kind === 'npc' && b.source >= 74),
  )
  legacy.removed = [[8, s.now + 850000]]
  const load = new Simulation(s.now, legacy)
  assert.ok(load.removed.has(8))
  assert.equal(load.bodies.size, s.bodies.size - 1)
  const again = new Simulation(s.now, load.save())
  assert.equal(again.bodies.size, load.bodies.size)
})
