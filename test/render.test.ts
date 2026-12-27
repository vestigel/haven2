import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, InstancedMesh } from 'three'
import { Clouds } from '../src/render/clouds.ts'
import { Resolution } from '../src/render/resolution.ts'
import { partModel } from '../src/render/architecture.ts'
import { distantTile } from '../src/render/landscape.ts'
import { drawDistance } from '../src/render/traffic.ts'
import { body } from '../src/shared/state.ts'
import { parts } from '../src/shared/map.ts'

test('simultaneous impacts have separate translucent billows and a limited screen tint', () => {
  const scene = new Scene()
  const veil = { hidden: true, style: { opacity: '' } }
  const clouds = new Clouds(veil)
  const cloud = { building: 0, x: 0, y: 0, z: 0, radius: 6, height: 7, start: 1000 }
  const eye = { x: 0, y: 2, z: 0 }
  clouds.draw(scene, [cloud, { ...cloud, x: 8 }], eye, 4000)
  assert.deepEqual(
    scene.children.map((m) => m.position.x),
    [0, 8],
  )
  for (const mesh of scene.children) {
    assert.ok(mesh instanceof InstancedMesh)
    assert.ok(mesh.material.transparent && !mesh.material.depthWrite)
    assert.ok(mesh.material.opacity > 0 && mesh.material.opacity < 0.3)
  }
  assert.ok(!veil.hidden && Number(veil.style.opacity) > 0 && Number(veil.style.opacity) < 0.4)
  clouds.draw(scene, [], eye, 13000)
  assert.ok(veil.hidden)
  assert.equal(scene.children.length, 0)
})

test('resolution responds to sustained load, ignores isolated stalls and recovers gradually', () => {
  const resolution = new Resolution()
  resolution.update(0.08)
  for (let i = 0; i < 60; i++) resolution.update(1 / 60)
  assert.equal(resolution.scale, 1)
  for (let i = 0; i < 48; i++) resolution.update(i % 2 ? 0.05 : 1 / 60)
  assert.ok(resolution.scale < 1)
  for (let i = 0; i < 100; i++) resolution.update(0.06)
  assert.equal(resolution.scale, 0.625)
  for (let i = 0; i < 180; i++) resolution.update(1 / 60)
  assert.equal(resolution.scale, 0.625)
  for (let i = 0; i < 720; i++) resolution.update(1 / 60)
  assert.equal(resolution.scale, 1)
})

test('distant buildings and palms use at most half as many triangles as nearby ones', () => {
  for (const kind of ['wall', 'roof', 'palm']) {
    const part = parts.find((p) => p.kind === kind)!
    const full = partModel(part)
    const simple = partModel(part, true)
    assert.ok(simple.index.length > 0 && simple.index.length * 2 <= full.index.length, kind)
  }
})

test('distant terrain keeps all edge vertices and covers the whole tile with fewer triangles', () => {
  const stride = 257,
    first = 32 * stride + 32
  const indices = distantTile(first, stride).array
  assert.ok(indices.length < (32 * 32 * 6) / 4)
  const used = new Set(indices)
  for (let i = 0; i <= 32; i++) {
    for (const edge of [i, i + 32 * stride, i * stride, i * stride + 32]) assert.ok(used.has(first + edge))
  }
  const point = (i: number) => [(i - first) % stride, Math.floor((i - first) / stride)]
  let area = 0
  for (let i = 0; i < indices.length; i += 3) {
    const [x, z] = point(indices[i]),
      [bx, bz] = point(indices[i + 1]),
      [cx, cz] = point(indices[i + 2])
    const triangle = ((bz - z) * (cx - x) - (bx - x) * (cz - z)) / 2
    assert.ok(triangle > 0)
    area += triangle
  }
  assert.equal(area, 32 * 32)
})

test('players, their occupied vehicles and drones draw out to 190 meters', () => {
  const player = body(1, 'player', 0, 1, 0, 1, 2, 1)
  const car = body(2, 'car', 0, 1, 0, 2, 1.48, 4.45)
  const drone = body(3, 'drone', 0, 1, 0, 1, 1, 1)
  const s = { bodies: new Map([[player.id, player]]), removed: new Map<number, number>(), craters: [] }
  assert.equal(drawDistance(s, car, false), 95)
  player.ride = car.id
  car.owner = player.id
  for (const b of [player, car, drone]) assert.equal(drawDistance(s, b, false), 190)
})
