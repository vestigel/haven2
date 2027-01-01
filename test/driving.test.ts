import { Earth } from '../src/shared/earth.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulation } from '../src/shared/simulation.ts'
import { cruise, trafficCar } from '../src/shared/traffic.ts'
import { drive, flyCar, integrate, velocity } from '../src/shared/physics.ts'
import {
  body,
  idle,
  isRocketCar,
  isSpeedCar,
  JETSTREAM,
  STEP,
  weapons,
  type SceneState,
} from '../src/shared/state.ts'
import { district } from '../src/shared/map.ts'
import { shoot } from '../src/shared/weapons.ts'
import { position } from '../src/shared/math.ts'
import { Encoder, decode } from '../src/shared/wire.ts'

const empty = (): SceneState => ({ bodies: new Map(), earth: new Earth(), removed: new Map() })

test('stalled traffic backs up, passes on the free side and returns to the lane', () => {
  for (const blocked of [-1, 1]) {
    const s = empty()
    const car = trafficCar(1, 0, 0, 0.4, 0)
    const { x, z } = car
    s.bodies.set(car.id, car)
    s.bodies.set(2, body(2, 'block', x + 4, 1, z, 2, 2, 2))
    s.bodies.set(3, body(3, 'block', x + 4, 1, z + blocked * 4.3, 2, 2, 2))
    let reversed = false,
      passed = false
    for (let i = 0; i < 270; i++) {
      cruise(car, s, STEP)
      integrate(car, s, STEP, () => false)
      if (car.x < x - 2) reversed = true
      if (Math.abs(car.x - x - 4) < 1) {
        assert.ok((car.z - z) * blocked < -3)
        passed = true
      }
    }
    assert.ok(reversed && passed)
    assert.ok(car.x > x + 20 && Math.abs(car.z - z) < 0.5)
  }
})

test('gunfire and near misses make traffic swerve and speed away temporarily', () => {
  for (const miss of [0, 1.4, 5]) {
    const s = new Simulation()
    s.bodies.clear()
    const car = trafficCar(1, 0, 0, 0.25, 0)
    s.bodies.set(1, car)
    car.grounded = true
    const { x, y, z, yaw } = car
    s.gunshot({ x: x - 10, y, z: z + miss }, { x: x + 3, y, z: z + miss }, true)
    const advance = () => {
      cruise(car, s, STEP)
      integrate(car, s, STEP, () => false)
    }
    let turn = 0
    for (let i = 0; i < 60; i++) {
      advance()
      turn = Math.max(turn, Math.abs(car.yaw - yaw))
    }
    if (miss === 5) {
      assert.ok(velocity(car) < 12 && turn < 0.01)
    } else {
      assert.ok(velocity(car) > 18 && turn > 0.15)
      for (let i = 0; i < 100; i++) advance()
      assert.ok(velocity(car) < 12)
    }
  }
})

test('any missing tire disables steering, including in flight, but leaves throttle and brakes', () => {
  for (const mask of [1, 2, 4, 8, 15]) {
    const car = trafficCar(1, 0, 0, 0.5, 0)
    car.tires = mask
    car.grounded = true
    const yaw = car.yaw
    for (let i = 0; i < 30; i++) drive(car, 1, 1, false, STEP)
    const speed = velocity(car)
    assert.ok(speed > 1)
    drive(car, 0, -1, true, STEP)
    assert.equal(car.yaw, yaw)
    assert.ok(velocity(car) < speed)
    car.style = JETSTREAM
    flyCar(car, 1, 1, true, STEP)
    assert.equal(car.yaw, yaw)
  }
})

test('old rooms gain two Jetstreams and one Comet and the Comet has a clear high-speed run', () => {
  const save = new Simulation(1000).save()
  save.bodies = save.bodies.filter((b) => !isSpeedCar(b) && !isRocketCar(b))
  const s = new Simulation(2000, save)
  const car = [...s.bodies.values()].find(isSpeedCar)!
  const p = s.bodies.get(s.join('Racer'))!
  Object.assign(p, position(car))
  s.interact(p)
  assert.equal(p.ride, car.id)
  s.input(p.id, { ...idle(), move: 1 })
  for (let i = 0; i < 100; i++) s.step()
  assert.ok(velocity(car) > 100 && car.hp === 150)
  assert.equal(car.z, p.z)
  const saved = new Simulation(s.now, s.save())
  const fleet = [...saved.bodies.values()]
  assert.equal(fleet.filter(isSpeedCar).length, 1)
  assert.equal(fleet.filter(isRocketCar).length, 2)
  assert.equal(saved.bodies.get(car.id)?.z, car.z)
  s.hurt(car, 200, 0)
  s.now += 30000
  s.restore()
  assert.ok(isSpeedCar(car) && car.hp === 150)
})

test('rooms with one Jetstream keep it and gain a second at a separate spot', () => {
  const save = new Simulation(1000).save()
  const jets = save.bodies.filter(isRocketCar)
  assert.equal(jets.length, 2)
  save.bodies = save.bodies.filter((b) => b.id !== jets[1].id)
  const s = new Simulation(2000, save)
  const restored = [...s.bodies.values()].filter(isRocketCar)
  assert.equal(restored.length, 2)
  assert.ok(s.bodies.has(jets[0].id))
  assert.notDeepEqual(position(restored[0]), position(restored[1]))
})

test('the two Jetstreams start in separate districts and the old southern pair splits on load', () => {
  const save = new Simulation(1000).save()
  const jets = save.bodies.filter(isRocketCar)
  assert.deepEqual(jets.map(district), ['Ocean Drive', 'North Hills'])
  Object.assign(jets[1], { x: -6, z: 120 })
  const restored = new Simulation(2000, save)
  const cars = [...restored.bodies.values()].filter(isRocketCar)
  assert.deepEqual(cars.map(district), ['Ocean Drive', 'North Hills'])
  assert.equal(cars[1].id, jets[1].id)
  Object.assign(cars[1], { x: -100, z: 45 })
  const moved = new Simulation(3000, restored.save())
  assert.deepEqual(position(moved.bodies.get(cars[1].id)!), position(cars[1]))
})

test('Jetstreams consume taps, held fire and the remote until the driver exits', () => {
  const s = new Simulation(1000)
  const p = s.bodies.get(s.join('Pilot'))!
  const jet = [...s.bodies.values()].find(isRocketCar)!
  Object.assign(p, position(jet))
  s.interact(p)
  assert.equal(p.ride, jet.id)
  const bomb = s.create('bomb', 20, 1, 20, 0.2, 0.2, 0.2)
  bomb.owner = p.id
  for (let weapon = 1; weapon <= weapons.length; weapon++) {
    const input = { ...idle(), weapon, fire: true, detonate: true }
    s.input(p.id, input)
    s.player(p, input, STEP)
    shoot(s, p, input)
    assert.ok(p.cooldown <= 0)
    assert.ok(!s.queuedFire.has(p.id) && !p.held && !p.hook)
    assert.ok(s.bodies.has(bomb.id))
  }
  s.input(p.id, { ...idle(), fire: true, weapon: 2 })
  s.input(p.id, { ...idle(), weapon: 2, brake: true })
  s.player(p, s.inputs.get(p.id)!, STEP)
  assert.ok(jet.boosting)
  assert.ok(!s.queuedFire.has(p.id))
  assert.ok(!s.effects.length)
  s.interact(p)
  s.player(p, { ...idle(), fire: true, detonate: true }, STEP)
  assert.ok(!s.bodies.has(bomb.id))
  assert.ok(s.effects.some((e) => e.type === 'shot'))
})

test('Jetstream launches, pitches, turns, replicates thrust and lands on release', () => {
  const s = new Simulation(1000)
  const jet = [...s.bodies.values()].find(isRocketCar)!
  const p = s.bodies.get(s.join('Pilot'))!
  const remote = empty(),
    encoder = new Encoder()
  Object.assign(p, position(jet))
  s.interact(p)
  s.step()
  decode(remote, encoder.snapshot(s, true))
  const peer = remote.bodies.get(jet.id)!
  assert.ok(isRocketCar(peer) && !peer.boosting)
  s.input(p.id, { ...idle(), brake: true, move: 1 })
  for (let i = 0; i < 45; i++) s.step()
  decode(remote, encoder.snapshot(s, false))
  assert.ok(peer.boosting && !peer.grounded && peer.y > 15 && peer.pitch > 0.7)
  const yaw = jet.yaw
  s.input(p.id, { ...idle(), brake: true, strafe: -1, move: -1 })
  for (let i = 0; i < 10; i++) s.step()
  assert.ok(jet.yaw < yaw - 0.45 && jet.pitch < 0)
  s.input(p.id, idle())
  for (let i = 0; i < 180 && !jet.grounded; i++) s.step()
  decode(remote, encoder.snapshot(s, false))
  assert.ok(!peer.boosting && peer.grounded && peer.hp === 150)
  assert.equal(p.ride, jet.id)
  s.input(p.id, { ...idle(), jump: true })
  s.step()
  assert.ok(jet.boosting)
  s.leave(p.id)
  s.step()
  assert.ok(!jet.boosting)
})
