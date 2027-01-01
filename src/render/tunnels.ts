import * as T from 'three'
import { bounds, mapWidth, mapDepth } from '../shared/city.ts'
import { north, stride, terrainHeight, west, type Earth } from '../shared/earth.ts'
import { rim } from '../shared/slopes.ts'

// Project gravel onto all three planes so it follows a slope around onto
// a shaft wall without stretching into vertical streaks.
export function soilMaterial(gravel: T.Texture, streets: T.Texture) {
  const material = new T.MeshLambertMaterial({ map: gravel, vertexColors: true })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.streets = { value: streets }
    const varyings = 'varying vec3 soilPosition; varying vec3 soilNormal; varying float erosion;\n'
    shader.vertexShader =
      'attribute float cutDepth;\n' +
      varyings +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n soilPosition=position*.25; soilNormal=normal; erosion=cutDepth;',
      )
    shader.fragmentShader =
      'uniform sampler2D streets;\n' +
      varyings +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      vec3 blend=pow(abs(soilNormal),vec3(4.));
      blend/=max(.001,blend.x+blend.y+blend.z);
      vec3 gravel = texture2D(map,soilPosition.zy).rgb*blend.x
                        + texture2D(map,soilPosition.xz).rgb*blend.y
                        + texture2D(map,soilPosition.xy).rgb*blend.z;
      vec2 uv=(vec2(soilPosition.x,-soilPosition.z)*4. + vec2(${-bounds.west}.,${bounds.south}.))
                / vec2(${mapWidth}.,${mapDepth}.);
      float exposed = smoothstep(.01,.45,erosion*(.7+gravel.r*2.));
      diffuseColor.rgb *= mix(texture2D(streets,uv).rgb,gravel,exposed);
      `,
      )
  }
  return material
}

export function tunnelGeometry(earth: Earth, ids: Iterable<number>) {
  const positions: number[] = [],
    indices: number[] = [],
    restored: number[] = []
  const vertices = new Map<string, number>()
  function vertex(x: number, y: number, z: number) {
    const key = x + '/' + y + '/' + z
    const old = vertices.get(key)
    if (old !== undefined) return old
    const index = positions.length / 3
    vertices.set(key, index)
    positions.push(x, y, z)
    restored.push(x, terrainHeight(x, z), z)
    return index
  }

  function append(id: number) {
    const x = west(id) + 1,
      z = north(id) + 1
    const neighbors = [id - 1, id + stride, id + 1, id - stride]
    const grade = rim.map(([dx, dz]) => terrainHeight(x + dx, z + dz))
    for (let i = 1; i < 8; i += 2) grade[i] = (grade[i - 1] + grade[(i + 1) % 8]) / 2
    for (const { gap, floors, ceilings } of earth.patches(id)) {
      const base = vertex(x, gap.floor, z)
      const roof = gap.ceiling === Infinity ? undefined : vertex(x, gap.ceiling, z)
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8
        const a = (y: number) => vertex(x + rim[i][0], y, z + rim[i][1])
        const b = (y: number) => vertex(x + rim[j][0], y, z + rim[j][1])
        indices.push(base, a(floors[i]), b(floors[j]))
        if (roof !== undefined) indices.push(roof, b(ceilings[j]), a(ceilings[i]))

        // Most edges already coincide. Only exposed ledges, such as the
        // roof of a tunnel opening into a shaft, need a vertical face.
        let bottomA = floors[i],
          bottomB = floors[j]
        function wall(left: number, right: number) {
          if (left > bottomA) indices.push(a(left), b(right), a(bottomA))
          if (right > bottomB) indices.push(a(bottomA), b(right), b(bottomB))
        }
        const side = i >> 1
        const next = neighbors[side]
        if (earth.columns.has(next)) {
          // The other tile traverses this same half-edge in reverse.
          const u = (6 + 4 * side - i) % 8,
            v = (u + 7) % 8
          for (const other of earth.patches(next)) {
            if (other.gap.ceiling <= gap.floor || other.gap.floor >= gap.ceiling) continue
            if (other.gap.floor > gap.floor) wall(other.floors[u], other.floors[v])
            bottomA = other.ceilings[u]
            bottomB = other.ceilings[v]
          }
        }
        const top = roof === undefined ? grade : ceilings
        wall(top[i], top[j])
      }
    }
  }
  // The next tile shares the same rim positions. Include its adjacent
  // triangles when averaging normals, then draw only this tile's triangles.
  const tile = new Set(ids)
  const border = new Set<number>()
  for (const id of tile) {
    append(id)
    for (const [dx, dz] of rim) {
      const next = id + dx + dz * stride
      if (!tile.has(next) && earth.columns.has(next)) border.add(next)
    }
  }
  const count = indices.length
  for (const id of border) append(id)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.morphAttributes.position = [new T.Float32BufferAttribute(restored, 3)]
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.setDrawRange(0, count)
  const normals = geometry.getAttribute('normal')
  const colors = [],
    depths = []
  for (let i = 0; i < normals.count; i++) {
    const depth = Math.max(0, restored[i * 3 + 1] - positions[i * 3 + 1])
    depths.push(depth)
    const shade = 1 + Math.min(1, depth * 2) * (0.24 * normals.getY(i) - 0.14)
    colors.push(shade, shade, shade)
  }
  geometry.setAttribute('cutDepth', new T.Float32BufferAttribute(depths, 1))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return geometry
}
