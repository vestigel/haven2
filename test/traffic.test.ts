import { Earth } from '../src/shared/earth.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulation } from '../src/shared/simulation.ts'
import { NUKE_BLAST, idle, isTank, STEP, weapons, type SceneState } from '../src/shared/state.ts'
import { dist, position } from '../src/shared/math.ts'
import { bounds, ground, buildings, nearby } from '../src/shared/map.ts'
import { decode, Encoder } from '../src/shared/wire.ts'
import { hold } from '../src/shared/weapons.ts'
import { circuits } from '../src/shared/traffic.ts'

test('joining, manual respawn and returning from death use clear, varied starts', () => {
  const s = new Simulation(1000)
  const locations = new Set()
  for (let j = 0; j < 8; j++) {
    const p = s.bodies.get(s.join('Driver'))!
    const start = position(p)
    locations.add(p.x + '/' + p.z)
    assert.equal(p.y, ground(p.x, p.z) + p.h / 2)
    assert.equal(nearby(p.x, p.z, 0.5).size, 0)
    s.player(p, { ...idle(), respawn: true }, STEP)
    assert.ok(dist(p, start) >= 35)
    const next = position(p)
    p.immune = 0
    s.hurt(p, 101, 0)
    s.now += 2600
    s.restore()
    assert.ok(dist(p, next) >= 35)
    assert.equal(p.hp, 100)
    assert.equal(p.immune, 5)
  }
  assert.ok(locations.size > 1)
})

test('traffic turns, a driver can take over, and a wreck returns to traffic after 30s', () => {
  const s = new Simulation(1000)
  const cars = [...s.bodies.values()].filter((b) => b.kind === 'car' && circuits[b.source])
  assert.equal(cars.length, 56)
  const positions = cars.map(position)
  const turns = cars.map((b) => b.target)
  for (let i = 0; i < 120; i++) s.step()
  assert.ok(cars.filter((c, i) => dist(c, positions[i]) > 10).length > 48)
  assert.ok(cars.some((c, i) => c.target !== turns[i]))
  const car = cars[0],
    p = s.bodies.get(s.join('Driver'))!
  Object.assign(p, position(car))
  s.interact(p)
  assert.equal(p.ride, car.id)
  assert.equal(car.target, 0)
  s.hurt(car, car.hp, 0)
  assert.equal(p.ride, 0)
  const wreck = position(car)
  s.now += 29999
  s.restore()
  assert.equal(car.hp, 0)
  hold(s, p, car)
  s.now++
  s.restore()
  assert.ok(dist(car, wreck) >= 35)
  assert.equal(p.held, 0)
  assert.equal(car.tires, 0)
  assert.equal(car.hp, 150)
  assert.ok(car.target)
  assert.ok(s.earth.columns.size)
})

test('the tank overrides every weapon and remote, with normal fire restored on exit', () => {
  const s = new Simulation(0)
  const p = s.bodies.get(s.join('Driver'))!,
    tank = [...s.bodies.values()].find(isTank)!
  Object.assign(p, position(tank))
  s.interact(p)
  assert.equal(p.ride, tank.id)
  const bomb = s.create('bomb', 20, 1, 20, 0.2, 0.2, 0.2)
  bomb.owner = p.id
  for (let weapon = 1; weapon <= weapons.length; weapon++) {
    p.cooldown = 0
    s.player(p, { ...idle(), weapon, fire: true, detonate: true, pitch: 0 }, STEP)
    const rocket = [...s.bodies.values()].find((b) => b.kind === 'rocket')!
    assert.equal(rocket.style, 1)
    assert.equal(rocket.owner, p.id)
    assert.ok(rocket.vz < -70)
    assert.equal(p.weapon, 2)
    assert.equal(p.held, 0)
    assert.ok(s.bodies.has(bomb.id))
    Object.assign(rocket, { x: 35, y: 1, z: 0 })
    s.hurt(rocket, 999, p.id)
    assert.ok(s.effects.some((e) => e.type === 'blast' && e.scale === 17))
  }
  assert.equal(
    s.effects.some((e) => e.type === 'shot'),
    false,
  )
  s.interact(p)
  p.cooldown = 0
  s.player(p, { ...idle(), fire: true }, STEP)
  assert.ok(s.effects.some((e) => e.type === 'shot'))
})

test('hidden pickup waits for a rival, warns the room, and follows one moving opponent', () => {
  const s = new Simulation(0)
  const a = s.bodies.get(s.join('One'))!
  const pickup = position(s.nuke!)
  assert.ok(buildings.some((b) => Math.abs(b.x - pickup.x) < b.w / 2 && Math.abs(b.z - pickup.z) < b.d / 2))
  Object.assign(a, position(pickup))
  s.step()
  assert.equal(s.nuke?.target, 0)
  // Keep both rivals inside the map, above buildings and out of the Marshal's range.
  // Join the farther rival first to exercise nearest-opponent selection.
  const direction = pickup.x < (bounds.west + bounds.east) / 2 ? 1 : -1
  const offset = direction * 2 * NUKE_BLAST
  const c = s.bodies.get(s.join('Three'))!
  Object.assign(c, { x: pickup.x + 2 * offset, y: 100, z: pickup.z })
  const b = s.bodies.get(s.join('Two'))!
  Object.assign(b, { x: pickup.x + offset, y: 100, z: pickup.z, immune: 0 })
  const encoder = new Encoder()
  const view: SceneState = { bodies: new Map(), removed: new Map(), earth: new Earth() }
  const start = s.now
  for (let i = 0; i < 3; i++) {
    b.z += 4
    s.step(STEP, start + i * 1000)
    decode(view, encoder.snapshot(s, !i))
    assert.equal(view.nuke?.target, b.id)
    assert.equal(view.nuke?.owner, a.id)
    assert.equal(view.nuke?.remaining, 3000 - i * 1000)
    assert.equal(view.nuke?.z, b.z)
    assert.equal(b.hp, 100)
  }
  s.step(STEP, start + 3000)
  const packet = encoder.snapshot(s, false)
  decode(view, packet)
  assert.equal(view.nuke, undefined)
  assert.ok(packet.effects.some((e) => e.type === 'blast' && e.scale === NUKE_BLAST && e.z === b.z))
  assert.equal(b.hp, 0)
  assert.equal(a.hp, 100)
  assert.equal(c.hp, 100)
  const dropped = s.now
  const saved = s.save()
  assert.equal(saved.nukeReady, dropped + 300_000)
  s.step(STEP, dropped + 299_999)
  decode(view, encoder.snapshot(s, false))
  assert.equal(view.nuke, undefined)
  s.step(STEP, dropped + 300_000)
  decode(view, encoder.snapshot(s, false))
  assert.ok(s.nuke)
  assert.deepEqual(view.nuke, s.nuke)
  assert.notDeepEqual(position(s.nuke), pickup)

  // A room can resume on either side of the deadline.
  const reload = new Simulation(dropped + 90_000, saved)
  assert.equal(reload.nuke, undefined)
  reload.step(STEP, dropped + 300_000)
  assert.ok(reload.nuke)
  assert.notDeepEqual(position(reload.nuke), pickup)
  const late = new Simulation(dropped + 305_000, saved)
  assert.ok(late.nuke)
  assert.notDeepEqual(position(late.nuke), pickup)
  assert.deepEqual(new Simulation(late.now, late.save()).nuke, late.nuke)
})

test('a room uses every nuke hideout before repeating, including across saves', () => {
  let s = new Simulation(1000)
  const seen = new Set<string>()
  const count = buildings.filter((b) => b.d >= 16).length
  for (let i = 0; i < count; i++) {
    const owner = s.bodies.get(s.join('One'))!
    const rival = s.bodies.get(s.join('Two'))!
    const spot = position(s.nuke!)
    seen.add(JSON.stringify(spot))
    Object.assign(owner, spot)
    Object.assign(rival, { x: -510, y: 35, z: 230 })
    s.step()
    s.step(STEP, s.now + 3000)
    assert.equal(s.nuke, undefined)
    s = new Simulation(s.now + 300_000, s.save())
    assert.ok(s.nuke)
    assert.notDeepEqual(position(s.nuke), spot)
  }
  assert.equal(seen.size, count)
})

test('an old 90-second nuke deadline upgrades once, measured from the drop', () => {
  const dropped = 10_000
  const save = new Simulation(dropped).save()
  delete save.pickup
  delete save.usedNukeHideouts
  save.nukeReady = dropped + 90_000
  const s = new Simulation(dropped + 100_000, save)
  assert.equal(s.nuke, undefined)
  assert.equal(s.nukeReady, dropped + 300_000)
  assert.ok(new Simulation(dropped + 300_000, s.save()).nuke)
})

test('a departing target cancels the countdown and leaves a new pickup', () => {
  const s = new Simulation(0)
  const p = s.bodies.get(s.join('Owner'))!
  const other = s.join('Other')
  Object.assign(p, position(s.nuke!))
  s.step()
  assert.equal(s.nuke?.target, other)
  s.leave(other)
  s.step(STEP, 5000)
  assert.equal(s.nuke?.target, 0)
  assert.ok(!s.effects.some((e) => e.type === 'blast'))
})

test('legacy rooms gain the new fleet once and use the original time of destruction', () => {
  const s = new Simulation(10000)
  const save = s.save()
  save.version = 2
  save.bodies = save.bodies.filter(
    (b) => !isTank(b) && b.kind !== 'boss' && (b.kind !== 'car' || (b.source < 0 && b.z > -100)),
  )
  const wreck = save.bodies.find((b) => b.kind === 'car')!
  const old = position(wreck)
  wreck.hp = 0
  wreck.until = s.now + 900000
  const loaded = new Simulation(s.now + 29999, save)
  const count = (sim: Simulation) => [...sim.bodies.values()].filter((b) => b.kind === 'car').length
  assert.equal(count(loaded), count(s))
  assert.equal(loaded.bodies.get(wreck.id)!.hp, 0)
  const restored = new Simulation(s.now + 30000, loaded.save())
  assert.equal(count(restored), count(s))
  assert.equal(restored.bodies.get(wreck.id)!.hp, 150)
  assert.ok(dist(old, restored.bodies.get(wreck.id)!) >= 35)
})

test('a pedestrian returns on a new route on both sides of a room connection', () => {
  const s = new Simulation(10000)
  const npc = [...s.bodies.values()].find((b) => b.kind === 'npc')!
  const route = npc.source
  const encoder = new Encoder()
  const view: SceneState = { bodies: new Map(), removed: new Map(), earth: new Earth() }
  s.hurt(npc, 1, 0)
  decode(view, encoder.snapshot(s, true))
  const peer = view.bodies.get(npc.id)!
  assert.equal(peer.hp, 0)
  s.now += 30000
  s.restore()
  decode(view, encoder.snapshot(s, false))
  assert.equal(peer.hp, 100)
  assert.notEqual(peer.source, route)
  assert.equal(peer.source, npc.source)
  assert.ok(dist(peer, npc) < 0.01)
})

test('version 3 rooms retain their tanks, boss and train while adding traffic only once', () => {
  const prior = new Simulation(10000).save()
  prior.version = 3
  delete prior.pickup
  prior.bodies = prior.bodies.filter((b) =>
    b.kind === 'npc' ? b.source < 207 : b.kind !== 'car' || (b.source < 0 && b.z > -100),
  )
  const tank = prior.bodies.find(isTank)!
  Object.assign(tank, { x: -4.9, z: -18, hp: 98000 })
  const boss = prior.bodies.find((b) => b.kind === 'boss')!
  boss.hp = 1100
  const upgraded = new Simulation(10100, prior)
  for (const s of [upgraded, new Simulation(10200, upgraded.save())]) {
    const bodies = [...s.bodies.values()]
    assert.equal(s.save().version, 8)
    assert.equal(bodies.filter(isTank).length, 3)
    assert.equal(s.bodies.get(tank.id)?.hp, 98000)
    assert.equal(bodies.filter((b) => b.kind === 'boss').length, 1)
    assert.equal(s.bodies.get(boss.id)?.hp, 1100)
    assert.equal(bodies.filter((b) => b.kind === 'car' && b.target).length, 56)
    assert.equal(bodies.filter((b) => b.kind === 'npc').length, 267)
    assert.equal(s.train.length, 5)
    assert.equal(s.distance, prior.distance)
    assert.ok(s.nuke)
  }
})

test('a head-on collision transfers momentum without igniting damaged cars', () => {
  const s = new Simulation(1000)
  const a = s.create('car', 0, 0.74, -168, 2, 1.48, 4.45)
  const b = s.create('car', 0, 0.74, -174, 2, 1.48, 4.45)
  Object.assign(a, { hp: 1, vz: -45 })
  Object.assign(b, { hp: 1, vz: 45, yaw: Math.PI })
  s.step()
  assert.ok(a.vz > 0 && b.vz < 0)
  assert.equal(a.hp, 1)
  assert.equal(b.hp, 1)
})
