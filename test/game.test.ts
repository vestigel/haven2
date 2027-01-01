import { Earth } from '../src/shared/earth.ts'
import { droneTarget } from '../src/shared/drones.ts'
import { integrate, wheelHeight } from '../src/shared/physics.ts'
import { overlap } from '../src/shared/math.ts'
import { armedBombs, hold, release, shoot } from '../src/shared/weapons.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulation } from '../src/shared/simulation.ts'
import {
  ground,
  terrainHeight,
  inTunnel,
  loop,
  railAt,
  railPose,
  railOffset,
  city,
  parts,
  bounds,
  wedges,
  district,
  touchesRoad,
} from '../src/shared/map.ts'
import { idle, hitbox, parseInput, RESET, type SceneState } from '../src/shared/state.ts'
import { underground } from '../src/shared/railway.ts'
import { line } from '../src/shared/subway.ts'
import { Encoder, decode } from '../src/shared/wire.ts'
import { dist, random } from '../src/shared/math.ts'
import { routes } from '../src/shared/pedestrians.ts'

function game() {
  const s = new Simulation(1_000_000),
    p = s.bodies.get(s.join('Pilot'))!
  // These fixtures exercise specific geometry on Ocean Drive.
  Object.assign(p, { x: 1.6, y: 0.94, z: 12 })
  const input = s.inputs.get(p.id)!
  function ticks(n: number) {
    for (let i = 0; i < n; i++) s.step()
  }
  return { s, p, input, ticks }
}
test('a closed rail loop crosses the city and passes under solid ground', () => {
  let covered = 0
  for (let d = 0; d < loop; d += 0.5) {
    const a = railAt(d),
      b = railAt(d + 0.5)
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.501)
    if (underground(d)) {
      assert.ok(inTunnel(a.x, a.z))
      covered++
      assert.equal(ground(a.x, a.z), 0)
      assert.ok(ground(a.x, a.z, undefined, true) <= -11)
    }
  }
  assert.ok(covered > 1200)
})
test('rail grade and bank match both rails on the subway descent', () => {
  let inclined = 0
  for (let d = 0; d < loop; d++) {
    const pose = railPose(d)
    for (const side of [-1, 1]) {
      const offset = side * railOffset
      const x = pose.x + offset * Math.cos(pose.yaw)
      const z = pose.z + offset * Math.sin(pose.yaw)
      assert.ok(
        Math.abs(ground(x, z, undefined, underground(d)) - pose.y - offset * Math.tan(pose.roll)) < 1e-6,
      )
    }
    if (underground(d)) assert.ok(pose.y <= -11)
    if (Math.abs(pose.pitch) > 0.02) inclined++
  }
  assert.ok(inclined > 30)
  const { s, ticks } = game()
  s.distance = 30
  ticks(1)
  const bed = railPose(s.distance, 9)
  assert.ok(Math.abs(bed.pitch) > 0.02)
  assert.equal(s.train[0].pitch, bed.pitch)
  assert.equal(s.train[0].roll, bed.roll)
  assert.equal(s.train[0].y, bed.y + 2)
})
test('only the river valley cuts into the city plateau', () => {
  for (const gap of [city.west - bounds.west, city.north - bounds.north, bounds.south - city.south])
    assert.ok(gap - 12 >= 16 && gap - 12 <= 24)
  for (let z = bounds.north; z <= bounds.south; z += 2)
    if (z < -342 || z > -262) for (let x = bounds.west; x <= 30; x += 2) assert.equal(terrainHeight(x, z), 0)
  for (const [x, z] of [
    [-371, -198],
    [-212, -312],
    [-53, -312],
  ])
    assert.equal(ground(x, z), 0)
})
test('train flings wrecks and derails when the car explosion breaks its track', () => {
  const { s, p, ticks } = game(),
    engine = s.train[0],
    car = s.bodies.get(1)!
  car.x = engine.x + 4
  car.z = engine.z
  ticks(2)
  assert.equal(car.hp, 0)
  assert.ok(car.vy > 0)
  assert.equal(engine.hp, 100)
  assert.ok(s.earth.transit.gap(s.distance))
  assert.ok(s.derailed)
  assert.equal(s.stats.get(p.id)!.trains, 0)
})
test('an intact train resists damage and can be thrown', () => {
  const { s, p } = game()
  const engine = s.train[0]
  s.hurt(engine, 999, p.id)
  hold(s, p, engine)
  assert.equal(engine.hp, 100)
  assert.equal(p.held, engine.id)
  assert.ok(s.train.every((b) => b.holder === p.id))
  release(s, p, true)
  assert.ok(s.thrownTrain && s.derailed > s.now)
  assert.equal(s.stats.get(p.id)!.trains, 1)
  assert.ok(s.train.every((b) => !b.holder))
})
test('trampoline derails train, then it rejoins the loop', () => {
  const { s, p, ticks } = game(),
    e = s.train[0]
  const pad = s.create('pad', e.x + 3, 0.21, e.z, 2.8, 0.42, 2.8)
  hold(s, p, pad)
  release(s, p, false)
  ticks(1)
  assert.ok(s.derailed)
  assert.equal(s.stats.get(p.id)!.trains, 1)
  ticks(120)
  assert.ok(Math.abs(e.z + 46) > 3)
  ticks(779)
  assert.ok(s.derailed)
  ticks(3)
  assert.equal(s.derailed, 0)
})
test('players can board and dismount a moving train without controlling its speed', () => {
  const { s, p, input, ticks } = game(),
    e = s.train[0]
  p.x = e.x
  p.z = e.z + 4
  input.use = true
  ticks(2)
  assert.equal(p.ride, e.id)
  assert.equal(p.x, e.x)
  const start = s.distance
  ticks(1)
  const advance = s.distance - start
  for (const move of [-1, 1]) {
    input.move = move
    const before = s.distance
    ticks(1)
    assert.ok(Math.abs(s.distance - before - advance) < 1e-8)
  }
  input.move = 0
  input.use = true
  ticks(1)
  assert.equal(p.ride, 0)
})
test('chain explosions spare the shooter, deform terrain and expire on wall time', () => {
  const { s, p } = game()
  const [a, b, c] = [0, 4, 8].map((d) => s.create('car', p.x + d, 0.74, p.z, 2, 1.48, 4.45))
  s.hurt(a, a.hp, p.id)
  assert.equal(p.hp, 100)
  assert.equal(b.hp, 0)
  assert.equal(c.hp, 0)
  const z = c.z
  assert.ok(ground(c.x, z, s.earth) < -1)
  const reloaded = new Simulation(s.now + RESET + 1, s.save())
  assert.equal(reloaded.earth.columns.size, 0)
  assert.equal(reloaded.bodies.get(c.id)!.hp, 150)
  assert.notEqual(reloaded.bodies.get(c.id)!.z, z)
})
test('player health, infinite weapon selection and no fall or self damage', () => {
  const { s, p, input, ticks } = game()
  p.y = 70
  input.weapon = 3
  ticks(130)
  assert.equal(p.hp, 100)
  s.hurt(p, 300, p.id)
  assert.equal(p.hp, 100)
  s.hurt(p, 300, 999)
  assert.equal(p.hp, 0)
  ticks(85)
  assert.equal(p.hp, 100)
  assert.equal(p.weapon, 3)
})
test('the gravity gun pulls two real wall panels clear, stacks them in the street and resets', () => {
  const { s, p, input, ticks } = game()
  function place(pitch: number, level: number) {
    Object.assign(input, { weapon: 4, yaw: -Math.PI / 2, pitch, fire: true })
    ticks(1)
    input.fire = false
    ticks(40)
    const block = s.bodies.get(p.held)!
    const panel = parts[block.source]
    assert.equal(panel.kind, 'wall')
    assert.equal(panel.level, level)
    assert.ok(s.removed.has(panel.id))
    assert.ok(block.x - panel.x > 8, 'panel left the building')
    input.use = true
    ticks(5)
    return block
  }
  const bottom = place(-0.05, 0)
  assert.equal(bottom.y, bottom.h / 2)
  const top = place(0.265, 1)
  assert.notEqual(top.id, bottom.id)
  assert.equal(top.x, bottom.x)
  assert.equal(top.z, bottom.z)
  assert.equal(top.y, bottom.y + bottom.h)
  s.now += RESET + 10
  s.restore()
  for (const block of [bottom, top]) {
    assert.ok(!s.bodies.has(block.id))
    assert.ok(!s.removed.has(block.source))
  }
})
test('cars lift off the ramp and can fire while airborne', () => {
  const { s, p, input, ticks } = game(),
    car = s.bodies.get(1)!
  p.x = 5
  p.z = 10
  input.move = 1
  input.use = true
  ticks(57)
  assert.equal(p.ride, car.id)
  assert.equal(car.grounded, false)
  assert.ok(car.y > 1.25)
  input.fire = true
  ticks(1)
  assert.ok(s.effects.some((v) => v.type === 'shot'))
})
test('dead NPCs cannot fight and can still ragdoll', () => {
  const { s, p, input, ticks } = game()
  p.immune = 0
  for (const other of s.bodies.values()) if (other.kind === 'npc') s.bodies.delete(other.id)
  const n = s.create('npc', p.x, 0.87, p.z - 1, 0.68, 1.74, 0.68)
  n.yaw = Math.PI
  s.hurt(n, 1, p.id)
  input.fire = true
  ticks(1)
  input.fire = false
  ticks(120)
  assert.equal(p.hp, 100)
  assert.equal(n.hp, 0)
  hold(s, p, n)
  release(s, p, true)
  assert.ok(n.stun > 0 && n.vz < -20)
  ticks(40)
  assert.equal(p.hp, 100)
})
test('solid pedestrians cannot walk through a stationary player or be crossed on foot', () => {
  const { s, p, input, ticks } = game()
  const n = s.create('npc', p.x, 0.87, p.z - 2, 0.68, 1.74, 0.68)
  n.yaw = Math.PI
  ticks(100)
  assert.ok(n.z <= p.z - 0.699)
  assert.equal(p.z, 12)
  input.move = 1
  ticks(10)
  assert.ok(n.z <= p.z - 0.699)
})
const crowd = (sim: Simulation) => [...sim.bodies.values()].filter((b) => b.kind === 'npc')

function checkSidewalks(sim: Simulation) {
  const walkers = crowd(sim)
  assert.equal(walkers.length, 267)
  assert.equal(new Set(walkers.map((n) => n.source)).size, walkers.length)
  for (const n of walkers) {
    assert.ok(touchesRoad(n.x, n.z, 0, 0) && !touchesRoad(n.x, n.z, 0, 0, 8))
    assert.ok(ground(n.x, n.z) >= 0)
    assert.ok(walkers.every((other) => other === n || dist(n, other) >= 5))
    const r = routes[n.source]
    for (const side of [-1, 1]) {
      const x = r.x + side * r.dx,
        z = r.z + side * r.dz
      assert.ok(touchesRoad(x, z, 0, 0) && !touchesRoad(x, z, 0, 0, 8))
    }
  }
  // The sand at Haven Beach has no sidewalk.
  const districts = new Set<string>(walkers.map(district))
  for (const id of [
    'Palm Heights',
    'West End',
    'Ocean Drive',
    'Cliffside',
    'South Bluffs',
    'North Hills',
    'North Quarter',
    'West Central',
    'Riverfront',
    'River Crossing',
  ])
    assert.ok(districts.has(id), id)
}

test('dead NPCs stay down for 30 seconds and return elsewhere across room reloads', (t) => {
  t.mock.method(Math, 'random', random(73))
  const { s } = game()
  checkSidewalks(s)
  for (const b of crowd(s)) s.hurt(b, 200, 0)
  const waiting = new Simulation(s.now + 29999, s.save())
  assert.ok(crowd(waiting).every((n) => !n.hp))
  const reloaded = new Simulation(s.now + 30000, waiting.save())
  checkSidewalks(reloaded)
  assert.ok(crowd(reloaded).every((n) => n.hp === 100 && dist(n, s.bodies.get(n.id)!) >= 35))
  const old = new Simulation(s.now).save()
  old.bodies = old.bodies.filter((b) => b.kind !== 'npc' || b.id < 45)
  for (const b of old.bodies) if (b.kind === 'npc') b.source = -1
  checkSidewalks(new Simulation(s.now, old))
})
test('old rooms disperse clustered walkers once and keep pending respawns', (t) => {
  t.mock.method(Math, 'random', random(42))
  const s = new Simulation(1000)
  const [dead, ...alive] = crowd(s)
  s.hurt(dead, 1, 0)
  for (const n of alive) Object.assign(n, { x: 0, z: 0, source: 1 })
  const save = s.save()
  save.version = 6
  const upgraded = new Simulation(s.now, save)
  assert.equal(upgraded.bodies.get(dead.id)!.hp, 0)
  const resumed = new Simulation(s.now + 30000, upgraded.save())
  checkSidewalks(resumed)
  for (const n of alive) {
    const restored = resumed.bodies.get(n.id)!
    assert.equal(restored.style, n.style)
    assert.equal(dist(restored, upgraded.bodies.get(n.id)!), 0)
  }
})
test('no automatic or solo drones, even after idle timers elapse', () => {
  const { s, p, ticks } = game()
  s.now += 600000
  s.input(p.id, { ...idle(), fire: true, weapon: 5 })
  ticks(3)
  assert.ok(![...s.bodies.values()].some((b) => b.kind === 'drone'))
})
test('only a player deploys a drone, it targets another player and spares its owner', () => {
  const { s, p, ticks } = game()
  const q = s.bodies.get(s.join('Target'))!
  Object.assign(q, { x: p.x, y: p.y, z: p.z - 12, immune: 0 })
  p.immune = 0
  s.input(p.id, { ...idle(), weapon: 5, fire: true })
  ticks(1)
  const drone = [...s.bodies.values()].find((v) => v.kind === 'drone')!
  assert.equal(drone.owner, p.id)
  assert.equal(drone.target, q.id)
  const d = dist(q, drone)
  ticks(10)
  assert.ok(dist(q, drone) < d)
  ticks(50)
  assert.ok(!s.bodies.has(drone.id))
  assert.equal(q.hp, 50)
  assert.equal(p.hp, 100)
  assert.ok(![...s.bodies.values()].some((b) => b.kind === 'drone'))
})
test('drone aims toward the selected opponent, never persists and despawns on disconnect', () => {
  const { s, p, ticks } = game()
  const q = s.bodies.get(s.join('North'))!,
    r = s.bodies.get(s.join('South'))!
  Object.assign(q, { x: p.x, y: p.y, z: -10 })
  Object.assign(r, { x: p.x, y: p.y, z: 24 })
  assert.equal(droneTarget(s, p, 0), r)
  assert.equal(droneTarget(s, p, p.id), r)
  const next = droneTarget(s, p, 0, true)!
  assert.equal(next, q)
  assert.equal(droneTarget(s, p, next.id, true), r)
  s.input(p.id, parseInput({ ...idle(), weapon: 5, targetId: next.id, yaw: Math.PI, fire: true })!)
  ticks(1)
  const d = [...s.bodies.values()].find((b) => b.kind === 'drone')!
  assert.equal(d.target, q.id)
  assert.ok(!s.save().bodies.some((b) => b.kind === 'drone'))
  s.leave(q.id)
  ticks(1)
  assert.equal(s.bodies.has(d.id), false)
})
test('solid ramp backs and sides stop fast cars, people, thrown objects and bombs', () => {
  const { s } = game()
  const r = wedges[0]
  for (const kind of ['player', 'npc', 'car', 'block', 'bomb'] as const) {
    const b = s.create(kind, r.x, 0.5, r.back - 2, 1, 1, 1)
    if (kind === 'car') Object.assign(b, { w: 2, d: 4.45, h: 1.48, y: 0.74 })
    b.z = r.back - b.d / 2 - 0.2
    b.yaw = Math.PI
    b.vz = 65
    b.grounded = true
    integrate(b, s, 1 / 30, () => false)
    assert.ok(b.z + b.d / 2 <= r.back + 0.001, kind + ' passed the back')
    assert.ok(b.vz <= 0)
    Object.assign(b, { x: r.x - r.w / 2 - b.w / 2 - 0.1, z: r.z - 1, vx: 47, vz: 0, vy: 0 })
    integrate(b, s, 1 / 30, () => false)
    assert.ok(b.x + b.w / 2 <= r.x - r.w / 2 + 0.001, kind + ' passed the side')
    s.bodies.delete(b.id)
  }
})
test('the cliff edge keeps the full footprint on land, including airborne vehicles', () => {
  const { s, p, ticks } = game(),
    car = s.bodies.get(1)!
  Object.assign(car, { x: bounds.east - 2, y: 19, z: bounds.north + 1, vx: 52, vz: -52, yaw: 0.9 })
  Object.assign(p, { x: bounds.west + 1, y: 10, z: bounds.south - 1, vx: -50, vz: 50 })
  ticks(1)
  const shape = hitbox(car)
  assert.ok(shape.x + shape.w / 2 <= bounds.east && shape.z - shape.d / 2 >= bounds.north)
  assert.ok(p.x - p.w / 2 >= bounds.west && p.z + p.d / 2 <= bounds.south)
  assert.ok(!overlap(shape, p))
})
test('room frames replicate changes, extras and departures', () => {
  const { s, p, ticks } = game(),
    encoder = new Encoder()
  const scene: SceneState = { bodies: new Map(), earth: new Earth(), removed: new Map() }
  decode(scene, encoder.snapshot(s, true))
  const q = s.join('Buddy')
  s.breakPart(parts[8], 'blast')
  ticks(2)
  s.bodies.get(q)!.hp = 55
  decode(scene, encoder.snapshot(s, false))
  assert.equal(scene.bodies.get(q)!.hp, 55)
  assert.ok(scene.removed.has(8))
  s.leave(p.id)
  decode(scene, encoder.snapshot(s, false))
  assert.ok(!scene.bodies.has(p.id))
})
test('untrusted input only controls actions, axes and camera', () => {
  assert.deepEqual(
    parseInput({ ...idle(), hp: 999, move: 500, strafe: Infinity, weapon: 8, fire: true, x: 2 }),
    {
      ...idle(),
      move: 1,
      weapon: 7,
    },
  )
})
test('brief taps fire once even if both events arrive between ticks', () => {
  const { s, p, ticks } = game()
  s.input(p.id, { ...idle(), fire: true })
  s.input(p.id, idle())
  ticks(6)
  assert.equal(s.effects.filter((e) => e.type === 'shot').length, 1)
})
test('a parked car saved atop a former hill settles onto the flat road', () => {
  const { s } = game()
  const x = -212,
    z = -312
  Object.assign(s.bodies.get(1)!, { x, z, y: 12.74, grounded: true })
  const reloaded = new Simulation(s.now, s.save())
  for (let i = 0; i < 45; i++) reloaded.step()
  const car = reloaded.bodies.get(1)!
  assert.ok(car.grounded)
  assert.ok(Math.abs(car.y - ground(x, z) - 0.74) < 0.1)
})
test('cars keep tire contact on a gradual descent into the subway', () => {
  const { s, p, input, ticks } = game()
  const car = s.bodies.get(1)!
  const x = line.west,
    z = line.z
  Object.assign(car, { x, z, y: ground(x, z) + 0.74, yaw: Math.PI / 2, vx: 12, grounded: true })
  car.y = wheelHeight(car, s).height + car.h / 2
  p.ride = car.id
  input.move = 0.3
  for (let tick = 0; tick < 60; tick++) {
    ticks(1)
    assert.ok(car.grounded)
  }
  assert.ok(ground(x, z) - ground(car.x, z, undefined, true) > 7)
})
test('a fast car lifts off at the crest of the subway descent', () => {
  const { s, p, ticks, input } = game()
  const car = s.bodies.get(1)!
  const x = line.west - 8,
    z = line.z
  Object.assign(car, { x, z, y: ground(x, z) + 0.74, yaw: Math.PI / 2, vx: 42, grounded: true })
  input.move = 1
  p.ride = car.id
  ticks(15)
  assert.equal(car.grounded, false)
  assert.ok(car.y > ground(car.x, car.z) + 1.2)
})
test('a pipe bomb waits for the remote, opens a shaft and spares its thrower', () => {
  const { s, input, p, ticks } = game()
  input.weapon = 3
  input.pitch = -1.15
  input.yaw = 0.25
  input.fire = true
  ticks(1)
  input.fire = false
  const bomb = [...s.bodies.values()].find((b) => b.kind === 'bomb')!
  assert.ok(bomb)
  ticks(120)
  assert.ok(s.bodies.has(bomb.id))
  assert.equal(s.earth.columns.size, 0)
  s.hurt(bomb, 999, p.id)
  assert.ok(s.bodies.has(bomb.id))
  p.immune = 0
  p.x = bomb.x
  p.z = bomb.z
  input.weapon = 1
  input.detonate = true
  ticks(1)
  assert.equal(input.detonate, false)
  assert.ok(!s.bodies.has(bomb.id))
  assert.ok(s.earth.columns.size)
  assert.equal(p.hp, 100)
})
test('a remote triggers only its owner’s group, even between ticks or after a gravity grab', () => {
  const { s, p, input, ticks } = game()
  const other = s.bodies.get(s.join('Other'))!
  // Keep the blast clear of parked cars, which can also explode.
  p.x = other.x = 30
  Object.assign(other, { y: p.y, z: p.z + 25 })
  input.weapon = p.weapon = 3
  const thrown = 12
  for (let i = 0; i < thrown; i++) shoot(s, p, input)
  const bombs = armedBombs(s, p.id)
  assert.equal(bombs.length, thrown)
  hold(s, other, bombs[0])
  release(s, other, true)
  other.weapon = 3
  shoot(s, other, { ...idle(), weapon: 3 })
  const [theirs] = armedBombs(s, other.id)
  assert.ok(theirs)
  hold(s, other, bombs[1])
  assert.equal(other.held, bombs[1].id)
  assert.ok(!s.save().bodies.some((b) => b.kind === 'bomb'))
  s.input(p.id, { ...idle(), detonate: true })
  s.input(p.id, idle())
  ticks(1)
  assert.equal(armedBombs(s, p.id).length, 0)
  assert.equal(other.held, 0)
  assert.ok(s.bodies.has(theirs.id))
  assert.equal(s.effects.filter((e) => e.type === 'blast').length, thrown)
  s.leave(other.id)
  assert.ok(!s.bodies.has(theirs.id))
  assert.equal(s.effects.filter((e) => e.type === 'blast').length, thrown)
})
test('a shot at a wheel causes a flat, then enough damage ignites the car', () => {
  const { s, p, input, ticks } = game()
  const car = s.bodies.get(1)!
  for (const b of s.bodies.values()) if (b !== car && b !== p && b.kind !== 'train') s.bodies.delete(b.id)
  Object.assign(p, { x: -1.05, z: 6 })
  Object.assign(car, { x: 0, z: 0, yaw: 0 })
  input.pitch = -0.52
  input.fire = true
  ticks(1)
  assert.ok(car.tires)
  ticks(22)
  assert.ok(car.hp > 80)
  ticks(245)
  assert.equal(car.hp, 0)
})
test('a trampoline can send a live pipe bomb high enough to spare the road', () => {
  const { s, p, input, ticks } = game()
  // Drop directly onto the pad. A ground hit no longer bounces onto it.
  const bomb = s.create('bomb', 13, 1.5, -6, 0.22, 0.22, 0.22)
  bomb.owner = p.id
  ticks(40)
  input.detonate = true
  ticks(1)
  assert.ok(s.effects.some((e) => e.type === 'bounce'))
  assert.ok(s.effects.some((e) => e.type === 'blast' && e.y > 9))
  assert.equal(s.earth.columns.size, 0)
})
