import { Earth } from '../src/shared/earth.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulation, usable } from '../src/shared/simulation.ts'
import { camera, hitbox, body, STEP, type SceneState } from '../src/shared/state.ts'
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
  initialDistance,
  streets,
  groves,
  touchesRoad,
  railPose,
  railSamples,
  nearby,
  ground,
  bridges,
  riverCenter,
  riverLevel,
  terrainHeight,
  wadingFloor,
} from '../src/shared/map.ts'
import { entrance, line, station, tunnel } from '../src/shared/subway.ts'
import { drive, integrate } from '../src/shared/physics.ts'
import { walk } from '../src/shared/pedestrians.ts'
import { underground, tunnelStart, tunnelEnd, nearRail } from '../src/shared/railway.ts'
import { dist, position, overlap } from '../src/shared/math.ts'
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

test('the city retains its bounds and stable panel IDs', () => {
  assert.deepEqual([mapWidth, mapDepth], [512, 576])
  assert.equal((city.east - city.west) * (city.south - city.north), 424 * 513)
  assert.ok(buildings.some((b) => b.x < -318))
  assert.ok(buildings.some((b) => b.z < -300))
  for (const b of buildings) {
    for (const x of [b.x - b.w / 2, b.x + b.w / 2])
      for (const z of [b.z - b.d / 2, b.z + b.d / 2]) assert.equal(surface(x, z, new Earth(), 1), b.base)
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

test('relocated lots keep their panels and clear every street, sidewalk and bank', () => {
  assert.equal(parts[20677].building, 77)
  assert.ok(buildings.some((b) => b.radius > 0 && b.floors >= 10))
  for (const [id, b] of buildings.entries()) {
    assert.ok(!touchesRoad(b.x, b.z, b.w, b.d), 'pavement at ' + id)
    assert.ok(buildingParts[id].some((p) => p.kind === 'entry'))
    if (id >= 78) assert.ok(buildingParts[id].every((p) => p.id > 20677))
    if (b.radius) assert.ok(buildingParts[id].some((p) => p.kind === 'wall' && p.curve))
    for (const other of buildings.slice(id + 1))
      assert.ok(
        Math.abs(b.x - other.x) > (b.w + other.w) / 2 || Math.abs(b.z - other.z) > (b.d + other.d) / 2,
        'overlapping lot ' + id,
      )
    for (let x = b.x - b.w / 2; x <= b.x + b.w / 2; x++)
      for (let z = b.z - b.d / 2; z <= b.z + b.d / 2; z++) assert.equal(terrainHeight(x, z), b.base)
  }
})

test('train weaves through both banks with clearance even over the subway', () => {
  const train = body(1, 'train', 0, 0, 0, 3.65, 4, 11.8)
  let crossing = false
  for (let d = 0; d < loop; d += 0.5) {
    const r = railPose(d)
    const next = railPose(d + 0.5)
    assert.ok(Math.abs(next.y - r.y) < 0.31)
    assert.ok(Math.cos(next.yaw - r.yaw) > 0.999)
    if (r.y === 0 && ground(r.x, r.z, undefined, true) < -10) crossing = true
    Object.assign(train, r, { y: r.y + 2 })
    const box = hitbox(train)
    for (const p of nearby(r.x, r.z, 7, box.y, 2)) assert.ok(!overlap(p, box), 'track blocked by ' + p.id)
  }
  assert.ok(crossing)
  assert.ok(railSamples.some((r) => r.z < -340))
  assert.ok(railSamples.some((r) => r.z > 120))
  assert.ok(railSamples.some((r, i) => underground(i) && r.z < -220))
  for (const b of new Simulation(0).bodies.values()) {
    if (b.kind !== 'pad' && b.kind !== 'tank' && !(b.kind === 'car' && !b.target)) continue
    assert.ok(!nearRail(b.x, b.z, 1), 'parked on rail ' + b.id)
    const box = hitbox(b)
    for (const p of nearby(b.x, b.z, 4)) assert.ok(!overlap(box, p), 'parked inside part ' + p.id)
  }
})

test('water passes under dry bridge decks, floods connected cuts, and drains behind a restored bank', () => {
  for (const b of bridges) {
    assert.ok(terrainHeight(b.x, b.z) < riverLevel)
    for (let j = -b.d / 2; j <= b.d / 2; j++) assert.equal(ground(b.x, b.z + j), 0)
  }
  const x = -390,
    z = 2 * Math.round(riverCenter(x) / 2)
  const s = new Simulation(1000)
  const pit = { x, y: 0, z: z + 46 }
  const level = () => wadingFloor(x, pit.z, s.earth, terrainHeight(x, pit.z, s.earth))
  s.dig(pit, 14, 0)
  assert.ok(level() < riverLevel - 1)
  s.dig({ x, y: 0, z: z + 25 }, 23, 0)
  assert.ok(level() < riverLevel - 1)
  s.now += 30000
  s.restore()
  assert.equal(level(), riverLevel - 1)
  s.now = s.earthRiseAt
  s.restore()
  assert.equal(level(), 0)
  assert.equal(wadingFloor(-162, -46, new Earth(), line.bed), line.bed)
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
  for (const x of streets.filter((x) => x > station.west && x < tunnel.east)) {
    assert.equal(surface(x, line.z, new Earth(), 1), 0)
    assert.ok(surface(x, line.z, new Earth(), engine.y) <= -11)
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
  assert.equal(s.earth.columns.size, 0)
})

test('cars can follow the curved subway both ways and pass under the surface crossing', () => {
  for (const dir of [-1, 1]) {
    const { s } = setup()
    const car = s.bodies.get(1)!
    s.bodies.clear()
    s.bodies.set(car.id, car)
    const start = dir > 0 ? tunnelStart : tunnelEnd
    // Steer along the rail centre, keeping the actual contact and collision solver.
    for (let i = 0; i < tunnelEnd - tunnelStart; i++) {
      const r = railPose(start + i * dir),
        next = railPose(start + (i + 1) * dir)
      if (!i) Object.assign(car, r, { y: r.y + car.h / 2, grounded: true })
      Object.assign(car, {
        yaw: r.yaw + (dir < 0 ? Math.PI : 0),
        vx: (next.x - r.x) / STEP,
        vz: (next.z - r.z) / STEP,
      })
      integrate(car, s, STEP, () => false)
      assert.ok(Math.hypot(car.x - next.x, car.z - next.z) < 0.01, 'wall at ' + i)
      assert.ok(car.y < tunnel.ceiling && car.grounded)
    }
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
  const view: SceneState = { bodies: new Map(), removed: new Map(), earth: new Earth() }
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

test('previous city saves retain damage and migrate the train to the correct level once', () => {
  for (const stopped of [false, true]) {
    const save = new Simulation(1000).save()
    save.version = 5
    save.distance = stopped ? 226 : 356
    save.stationUntil = stopped ? 6000 : 0
    save.removed = [[8, 51000]]
    const car = save.bodies.find((b) => b.kind === 'car')!
    Object.assign(car, { x: -390, z: riverCenter(-390), hp: 77, tires: 1 })
    const loaded = new Simulation(2000, save)
    assert.equal(loaded.distance, stopped ? stationDistance : initialDistance)
    assert.equal(loaded.train[0].y, stopped ? line.bed + 2 : 2)
    assert.equal(loaded.removed.get(8), 51000)
    const relocated = loaded.bodies.get(car.id)!
    assert.equal(ground(relocated.x, relocated.z), 0)
    assert.equal(relocated.hp, 77)
    assert.equal(relocated.tires, 1)
    loaded.step(STEP, 7000)
    const resumed = new Simulation(8000, loaded.save())
    assert.equal(resumed.distance, loaded.distance)
  }
})
