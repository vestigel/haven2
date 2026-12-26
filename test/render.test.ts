import test from 'node:test'
import assert from 'node:assert/strict'
import { Resolution } from '../src/render/resolution.ts'
import { partModel } from '../src/render/architecture.ts'
import { distantTile } from '../src/render/landscape.ts'
import { parts } from '../src/shared/map.ts'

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

test('distant buildings, palms and street fixtures use at most half as many triangles as nearby ones', () => {
  for (const kind of ['wall', 'roof', 'palm', 'light', 'signal']) {
    const part = parts.find((p) => p.kind === kind)!
    const full = partModel(part)
    const simple = partModel(part, true)
    assert.ok(simple.index.length > 0 && simple.index.length * 2 <= full.index.length, kind)
  }
})

test('distant terrain keeps all edge vertices and covers the whole tile with fewer triangles', () => {
  for (const [width, depth] of [
    [32, 32],
    [21, 25],
  ]) {
    const stride = 257,
      first = 32 * stride + 32
    const indices = distantTile(first, stride, width, depth).array
    assert.ok(indices.length < (width * depth * 6) / 4)
    const used = new Set(indices)
    for (let i = 0; i <= width; i++) assert.ok(used.has(first + i) && used.has(first + i + depth * stride))
    for (let j = 0; j <= depth; j++)
      assert.ok(used.has(first + j * stride) && used.has(first + j * stride + width))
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
    assert.equal(area, width * depth)
  }
})
