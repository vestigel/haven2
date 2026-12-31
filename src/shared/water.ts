import { bounds, mapWidth, mapDepth, riverCenter, riverLevel } from './city.ts'
import { opening } from './subway.ts'

// Follow the edges of the two-metre terrain triangles from the head of the
// river. A dry saddle separates pools even when both are below water level.
const stride = mapWidth / 2 + 1
const source = Math.round((riverCenter(bounds.west) - bounds.north) / 2) * stride
export function floodRiver(height: (index: number) => number) {
  const size = stride * (mapDepth / 2 + 1)
  const wet = new Uint8Array(size)
  const queue: number[] = []
  function visit(i: number) {
    if (wet[i] || height(i) >= riverLevel) return
    const x = bounds.west + (i % stride) * 2,
      z = bounds.north + Math.floor(i / stride) * 2
    if (opening(x, z)) return
    wet[i] = 1
    queue.push(i)
  }
  visit(source)
  for (const i of queue) {
    const left = i % stride > 0,
      right = i % stride < stride - 1
    if (left) visit(i - 1)
    if (right) visit(i + 1)
    if (i >= stride) {
      visit(i - stride)
      if (right) visit(i - stride + 1)
    }
    if (i + stride < size) {
      visit(i + stride)
      if (left) visit(i + stride - 1)
    }
  }
  return wet
}
