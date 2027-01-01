import { Earth } from '../src/shared/earth.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { body, camera, type SceneState } from '../src/shared/state.ts'
import { inLabelRange, showMapMarker } from '../src/ui/context.ts'
import { opponentVisible } from '../src/shared/weapons.ts'
import { buildingParts, stairSteps, storey } from '../src/shared/map.ts'
import { dist, forward, rayBox } from '../src/shared/math.ts'

function scene() {
  const p = body(1, 'player', -21, 0.94, 9, 0.72, 1.88, 0.72)
  const s: SceneState = { bodies: new Map([[1, p]]), earth: new Earth(), removed: new Map() }
  return { p, s }
}

test('camera stays on the player side of floors, stair treads and walls while aiming', () => {
  const { p, s } = scene()
  const obstacles = buildingParts[0].flatMap((b) => (b.kind === 'stairs' ? stairSteps(b) : [b]))
  for (const [x, y, z] of [
    [-21, 0.94, 9],
    [-21, storey + 0.94, 9],
    [-21, 2.94, 1.75],
    [-21, 2.4, 9],
    [-21, 0.94, 16.19],
  ]) {
    Object.assign(p, { x, y, z })
    for (let i = 0; i < 16; i++) {
      const yaw = (i * Math.PI) / 8
      for (const pitch of [-1.31, -0.6, -0.15, 0.4, 1.2]) {
        const { eye, front } = camera(s, p, yaw, pitch)
        assert.deepEqual(front, forward(yaw, pitch))
        const line = { x: eye.x - x, y: eye.y - y, z: eye.z - z }
        assert.ok(dist(eye, p) > 0.1)
        assert.ok(obstacles.every((b) => rayBox(p, line, b, 1) === Infinity))
      }
    }
  }
})

test('camera closes in for a moving vehicle or loose wall and opens back up when clear', () => {
  const { s, p } = scene()
  Object.assign(p, { x: 0, z: 16 })
  const normal = camera(s, p, 0, 0).eye
  for (const kind of ['car', 'block'] as const) {
    const blocker = body(2, kind, 0, 1.2, 19, 4, 2.4, 0.2)
    s.bodies.set(2, blocker)
    const close = camera(s, p, 0, 0).eye
    assert.ok(close.z < 18.9 && close.z > p.z)
    blocker.x = 10
    assert.deepEqual(camera(s, p, 0, 0).eye, normal)
  }
})

test('an overhead slab blocks a vehicle camera even if its normal pivot is above it', () => {
  const { s, p } = scene()
  const car = body(2, 'car', p.x, 0.74, p.z, 2, 1.48, 4.45)
  s.bodies.set(2, car)
  p.ride = car.id
  const slab = body(3, 'block', car.x, 2.2, car.z, 12, 0.2, 12)
  s.bodies.set(3, slab)
  const { eye } = camera(s, p, 0, -0.7)
  assert.ok(eye.y < slab.y - slab.h / 2)
  s.bodies.delete(3)
  assert.ok(camera(s, p, 0, -0.7).eye.y > eye.y)
})

test('opponent badges follow camera visibility as cover moves', () => {
  const { s, p } = scene()
  Object.assign(p, { x: 0, z: 16 })
  const eye = { x: 0, y: 2, z: 18 }
  const opponent = body(2, 'player', 0, 0.94, 10, 0.72, 1.88, 0.72)
  s.bodies.set(opponent.id, opponent)
  const visible = () => opponentVisible(s, p, eye, opponent)
  assert.equal(visible(), true)

  const wall = body(3, 'block', 0, 1, 14, 4, 2, 0.2)
  s.bodies.set(wall.id, wall)
  assert.equal(visible(), false)
  wall.z = 8
  assert.equal(visible(), true)
})

test('opponents have no map marker and their badge disappears beyond one block', () => {
  const { s, p } = scene()
  const opponent = body(2, 'player', p.x + 53, p.y, p.z, p.w, p.h, p.d)
  s.bodies.set(opponent.id, opponent)
  assert.equal(showMapMarker(s, opponent, false), false)
  assert.equal(showMapMarker(s, opponent, true), false)
  assert.equal(inLabelRange(p, p), false)
  assert.equal(inLabelRange(p, opponent), true)
  opponent.x += 0.01
  assert.equal(inLabelRange(p, opponent), false)
})

test('incoming drones have no badge, even at close range', () => {
  const { p } = scene()
  const drone = body(2, 'drone', p.x + 2, p.y, p.z, 1.55, 0.76, 1.55)
  drone.target = p.id
  assert.equal(inLabelRange(p, drone), false)
  drone.target = p.id + 1
  assert.equal(inLabelRange(p, drone), true)
})
