import { Earth } from '../src/shared/earth.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildingParts, buildings, city, ground, railPose, stationDistance } from '../src/shared/map.ts'
import { dist, position } from '../src/shared/math.ts'
import { Simulation } from '../src/shared/simulation.ts'
import {
  CAR_HEIGHT,
  crushed,
  idle,
  NUKE_BLAST,
  parseInput,
  STEP,
  weapons,
  type SceneState,
} from '../src/shared/state.ts'
import { decode, Encoder } from '../src/shared/wire.ts'
import { alertWitnesses, walk } from '../src/shared/pedestrians.ts'
import { moveTrain } from '../src/shared/train.ts'
import { dustProfile, obscured } from '../src/render/clouds.ts'

function room() {
  const s = new Simulation(1000)
  const encoder = new Encoder()
  const scene: SceneState = { bodies: new Map(), removed: new Map(), earth: new Earth() }
  function sync(full = false) {
    const packet = encoder.snapshot(s, full)
    decode(scene, JSON.parse(JSON.stringify(packet)))
    return packet
  }
  const player = (name: string) => s.bodies.get(s.join(name))!
  return { s, scene, sync, player }
}

test('kills replicate once with both names, survive respawns and reset when rejoining', () => {
  const { s, scene, sync, player } = room()
  const a = player('Río'),
    b = player('Dee')
  b.immune = a.immune = 0
  sync(true)
  s.hurt(a, 200, a.id)
  s.hurt(
    [...s.bodies.values()].find((v) => v.kind === 'npc')!,
    10,
    a.id,
  )
  assert.equal(a.kills, 0)
  s.hurt(b, 200, a.id)
  s.hurt(b, 200, a.id)
  const packet = sync()
  assert.deepEqual(packet.eliminations, [
    { killer: a.id, victim: b.id, killerName: a.name, victimName: b.name },
  ])
  assert.equal(scene.bodies.get(a.id)!.kills, 1)
  assert.equal(scene.bodies.get(b.id)!.kills, 0)
  s.hurt(a, 101, 0)
  s.now += 3000
  s.restore()
  assert.equal(a.kills, 1)
  assert.equal(sync().eliminations.length, 0)
  s.leave(a.id)
  assert.equal(player('Río').kills, 0)
})

test('spawns stay inside the street grid and moving players can switch every slot', () => {
  const { s, sync, scene, player } = room()
  const p = player('Skater')
  for (let i = 0; i < 100; i++) {
    assert.ok(p.x >= city.west && p.x <= city.east && p.z >= city.north && p.z <= city.south)
    s.respawn(p, 3)
  }
  assert.equal(weapons.length, 7)
  assert.equal(parseInput({ weapon: 0 })?.weapon, 1)
  Object.assign(p, { x: 17, y: 0.94, z: 45, grounded: true })
  sync(true)
  for (let weapon = 1; weapon <= weapons.length; weapon++) {
    const z = p.z
    s.player(p, { ...idle(), weapon, move: 1 }, STEP)
    sync()
    assert.ok(p.z < z)
    assert.equal(scene.bodies.get(p.id)!.weapon, weapon)
  }
})

test('nuke levels clipped buildings, prioritizes the flash, and replicates dust for one minute', () => {
  const { s, sync, scene } = room()
  const at = { x: -80, y: 16, z: -150 }
  for (let i = 0; i < 150; i++) s.fx('debris', at)
  s.explode(at, NUKE_BLAST, 0, 2)
  const packet = sync(true)
  assert.equal(packet.effects[0].scale, NUKE_BLAST)
  assert.equal(packet.effects[0].type, 'blast')
  let clipped = 0
  for (const [id, b] of buildings.entries()) {
    const dx = Math.max(0, Math.abs(at.x - b.x) - b.w / 2)
    const dz = Math.max(0, Math.abs(at.z - b.z) - b.d / 2)
    if (Math.hypot(dx, dz) > NUKE_BLAST) continue
    if (Math.hypot(at.x - b.x, at.z - b.z) > NUKE_BLAST) clipped++
    assert.ok(buildingParts[id].every((p) => scene.removed.has(p.id) && !scene.falling?.has(p.id)))
  }
  assert.ok(clipped)
  assert.ok(buildingParts[0].every((p) => !s.removed.has(p.id)))
  assert.ok(scene.clouds!.some((c) => c.building < 0))
  s.now += 59_999
  s.restore()
  sync()
  assert.equal(scene.clouds!.length, 1)
  assert.equal(new Simulation(s.now, s.save()).clouds.length, 1)
  s.now++
  s.restore()
  sync()
  assert.equal(scene.clouds!.length, 0)
})

test('dust grows at impacts, keeps nearby labels visible and settles after ten seconds', () => {
  const { s, scene, sync } = room()
  for (const p of buildingParts[0]) if (!p.level && p.kind === 'wall') s.breakPart(p, 'blast')
  s.resolveSupport()
  assert.equal(s.clouds.length, 0)
  for (let i = 0; i < 45; i++) s.step()
  sync(true)
  const clouds = scene.clouds!
  assert.ok(clouds.length > 1 && clouds.every((c) => c.y === 0))
  const c = clouds[0]
  const initial = dustProfile(c, 0)
  const expanded = dustProfile(c, 2000)
  assert.ok(initial.r < expanded.r && initial.h < expanded.h && initial.h < 0.5)
  const eye = { x: c.x, y: 2, z: c.z }
  assert.equal(obscured(clouds, eye, { ...eye, z: eye.z + 6 }, s.now), false)
  const from = { x: -50, y: 2, z: 3 },
    to = { x: 10, y: 2, z: 3 }
  assert.ok(!obscured(clouds, from, to, c.start))
  s.now = c.start + 9999
  assert.ok(obscured(clouds, from, to, s.now))
  s.now = Math.max(...clouds.map((q) => q.start)) + 11000
  s.restore()
  sync()
  assert.equal(scene.clouds!.length, 0)
  assert.ok(!obscured(scene.clouds, from, to, s.now))
})

test('the Marshal token expires after a minute unless its countdown has started', () => {
  const { s, player, sync, scene } = room()
  const p = player('Ace'),
    target = player('Fox')
  const boss = [...s.bodies.values()].find((b) => b.kind === 'boss')!
  const hidden = position(s.nuke!)
  s.hurt(boss, boss.hp, p.id)
  sync(true)
  const token = scene.marshalNuke!
  assert.equal(token.x, boss.x)
  assert.equal(token.z, boss.z)
  assert.equal(token.y, ground(boss.x, boss.z) + 1)
  const saved = s.save()
  assert.deepEqual(new Simulation(s.now + 59_999, saved).marshalNuke, token)
  const expired = new Simulation(s.now + 60_000, saved)
  assert.equal(expired.marshalNuke, undefined)
  assert.equal(expired.marshalDrop, undefined)
  assert.deepEqual(position(expired.nuke!), hidden)
  s.now += 59_000
  Object.assign(p, position(token))
  Object.assign(target, { x: 17, z: 45, y: 0.94, immune: 0 })
  s.step()
  sync()
  assert.equal(scene.marshalNuke!.target, target.id)
  assert.equal(scene.marshalNuke!.remaining, 3000)
  s.step(STEP, s.now + 3000)
  sync()
  assert.equal(target.hp, 0)
  assert.equal(p.kills, 1)
  assert.equal(scene.marshalNuke, undefined)
  assert.deepEqual(position(scene.nuke!), hidden)
})

test('a downward rocket launches the car and protects its driver even in a chain explosion', () => {
  const { s, player } = room()
  const p = player('Rocket'),
    car = s.bodies.get(1)!
  Object.assign(car, { x: 17, y: 0.74, z: 40, vx: 3, hp: 65 })
  const neighbor = s.create('car', 20, 0.74, 40, 2, CAR_HEIGHT, 4.45)
  Object.assign(p, { ride: car.id, immune: 0 })
  s.input(p.id, { ...idle(), weapon: 2, pitch: -1.3, fire: true })
  s.step()
  assert.equal(neighbor.hp, 0)
  assert.ok(car.vy > 16)
  assert.equal(car.hp, 65)
  assert.equal(p.hp, 100)
  assert.equal(p.ride, car.id)
  s.input(p.id, idle())
  for (let i = 0; i < 10; i++) s.step()
  assert.ok(car.y > 5 && p.y > car.y)
  s.explode(position(car), 8, player('Other').id)
  assert.equal(car.hp, 0)
})

test('tanks drive through live cars and wrecks in either insertion order and flattened cars respawn', () => {
  for (const wreck of [true, false]) {
    const { s, sync, scene } = room()
    const tank = [...s.bodies.values()].find((v) => v.kind === 'tank')!
    const car = wreck ? s.bodies.get(1)! : s.create('car', 0, 0, 0, 2, CAR_HEIGHT, 4.45)
    if (wreck) s.hurt(car, car.hp, 0)
    Object.assign(car, { x: 17, z: 40, y: 0.74, vx: 0, vy: 0, vz: 0 })
    Object.assign(tank, { x: 17, z: 45, y: 1.35, vz: -18 })
    sync(true)
    for (let i = 0; i < 17; i++) s.step()
    sync()
    assert.ok(crushed(scene.bodies.get(car.id)!))
    assert.ok(tank.z < car.z && tank.vz < 0)
    s.now = car.until + 1
    s.restore()
    sync()
    assert.equal(scene.bodies.get(car.id)!.h, CAR_HEIGHT)
    assert.equal(car.hp, 150)
  }
})

test('a train bounces a pedestrian player onto the roof and snaps back to the rail it meets', () => {
  const { s, player } = room()
  const p = player('Rider'),
    engine = s.train[0]
  Object.assign(p, { x: engine.x + 4, y: 0.94, z: engine.z, immune: 0 })
  s.step()
  assert.ok(s.effects.some((e) => e.type === 'bounce'))
  assert.equal(p.ride, engine.id)
  for (let i = 0; i < 13; i++) s.step()
  const roof = engine.y + engine.h / 2 + p.h / 2
  assert.ok(p.y > roof + 1)
  for (let i = 0; i < 16; i++) s.step()
  assert.equal(p.hp, 100)
  assert.equal(p.y, roof)
  s.derailed = s.now + 18000
  const bed = railPose(700)
  Object.assign(engine, bed, { y: bed.y + 2 })
  s.now = s.derailed - 1
  moveTrain(s, STEP)
  assert.ok(s.derailed)
  Object.assign(engine, bed, { y: bed.y + 2 })
  s.now = s.derailed
  moveTrain(s, STEP)
  assert.equal(s.derailed, 0)
  assert.ok(Math.abs(s.distance - 700) < 1)
  assert.ok(dist(engine, { ...bed, y: bed.y + 2 }) < 1)
  s.derailed = s.now + 15000
  s.thrownTrain = true
  for (const b of s.train) Object.assign(b, { x: -162, z: -46, y: 2, vy: 0 })
  moveTrain(s, STEP)
  assert.ok(s.derailed, 'street is above subway')
  Object.assign(engine, { y: railPose(stationDistance).y + 2, vy: 0 })
  s.now = s.derailed
  moveTrain(s, STEP)
  assert.equal(s.derailed, 0)
  assert.ok(Math.abs(s.distance - stationDistance) < 1)
})

test('some witnesses attack gunfire and visible violence, respect walls, then resume walking', () => {
  const { s, player, sync, scene } = room()
  const p = player('Loud')
  const npcs = [...s.bodies.values()].filter((n) => n.kind === 'npc')
  const fighter = npcs.find((n) => n.id % 3 === 0)!,
    peaceful = npcs.find((n) => n.id % 3 === 1)!
  Object.assign(p, { x: 17, y: 0.94, z: 40, immune: 0 })
  Object.assign(fighter, { x: 17, y: 0.87, z: 39, yaw: Math.PI })
  Object.assign(peaceful, { x: 18, y: 0.87, z: 41 })
  s.player(p, { ...idle(), fire: true, yaw: Math.PI / 2 }, STEP)
  assert.equal(peaceful.aggressor, 0)
  assert.equal(fighter.aggressor, p.id)
  for (let i = 0; i < 16; i++) walk(fighter, STEP, s)
  sync(true)
  assert.ok(scene.bodies.get(fighter.id)!.swing > 0)
  assert.equal(p.hp, 84)
  Object.assign(fighter, { x: -13.8, z: 0, cooldown: 0 })
  Object.assign(p, { x: -12.4, z: 0 })
  walk(fighter, STEP, s)
  assert.equal(p.hp, 84)
  s.now += 10_000
  walk(fighter, STEP, s)
  assert.equal(fighter.aggressor, 0)
  Object.assign(fighter, { x: 17, z: 40, yaw: 0 })
  Object.assign(peaceful, { x: 17, z: 36 })
  Object.assign(p, { x: 17, z: 24 })
  alertWitnesses(s, p, peaceful)
  assert.equal(fighter.aggressor, p.id)
})
