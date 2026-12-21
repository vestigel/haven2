import test from 'node:test'
import assert from 'node:assert/strict'
import { Resolution } from '../src/render/resolution.ts'
import { partModel } from '../src/render/architecture.ts'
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

test('distant buildings and palms use at most half as many triangles as nearby ones', () => {
  for (const kind of ['wall', 'roof', 'palm']) {
    const part = parts.find((p) => p.kind === kind)!
    const full = partModel(part)
    const simple = partModel(part, true)
    assert.ok(simple.index.length > 0 && simple.index.length * 2 <= full.index.length, kind)
  }
})
