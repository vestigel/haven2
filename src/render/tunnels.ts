import * as T from 'three'
import { north, stride, terrainHeight, west, type Earth } from '../shared/earth.ts'

// Face the geometry into the air space. Subtract the neighboring passages
// from each wall so connecting two tunnels removes the common face.
export function tunnelGeometry(earth: Earth, ids: Iterable<number>) {
  const positions: number[] = [],
    indices: number[] = [],
    uv: number[] = [],
    colors: number[] = []
  // The restored elevation at each corner also follows sloping river banks.
  const restored: number[] = []
  function vertex(x: number, y: number, z: number, u: number, v: number, shade: number) {
    positions.push(x, y, z)
    restored.push(x, terrainHeight(x, z), z)
    uv.push(u / 4, v / 4)
    colors.push(shade, shade, shade)
  }
  function quad() {
    const n = positions.length / 3
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  for (const id of ids) {
    const gaps = earth.columns.get(id)
    if (!gaps) continue
    const x = west(id),
      z = north(id)
    const corners = [
      [x, z],
      [x, z + 2],
      [x + 2, z + 2],
      [x + 2, z],
    ]
    const heights = corners.map(([u, v]) => terrainHeight(u, v))
    const neighbors = [id - 1, id + stride, id + 1, id - stride]
    for (const { floor, ceiling } of gaps) {
      quad()
      for (const [u, v] of corners) vertex(u, floor, v, u, v, 1.1)
      if (ceiling !== Infinity) {
        quad()
        for (let i = 3; i >= 0; i--) {
          const [u, v] = corners[i]
          vertex(u, ceiling, v, u, v, 0.62)
        }
      }
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4
        const [ax, az] = corners[i],
          [bx, bz] = corners[j]
        const a = ax === bx ? az : ax,
          b = ax === bx ? bz : bx
        let bottom = floor
        function wall(top: number) {
          if (top <= bottom) return
          const left = Math.min(top, heights[i]),
            right = Math.min(top, heights[j])
          quad()
          vertex(ax, left, az, a, left, 1)
          vertex(bx, right, bz, b, right, 1)
          vertex(bx, bottom, bz, b, bottom, 0.72)
          vertex(ax, bottom, az, a, bottom, 0.72)
        }
        for (const gap of earth.columns.get(neighbors[i]) ?? []) {
          if (gap.floor >= ceiling) break
          wall(gap.floor)
          bottom = Math.max(bottom, gap.ceiling)
        }
        wall(ceiling)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.morphAttributes.position = [new T.Float32BufferAttribute(restored, 3)]
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}
