import * as T from 'three'
import { bounds, mapWidth, mapDepth } from '../shared/city.ts'
import { lavaLevel, north, stride, terrainHeight, west, type Earth } from '../shared/earth.ts'
import { rim } from '../shared/slopes.ts'

// Project gravel onto all three planes so it follows a slope around onto
// a shaft wall without stretching into vertical streaks.
export function soilMaterial(gravel: T.Texture, streets: T.Texture) {
  const material = new T.MeshLambertMaterial({ map: gravel, vertexColors: true })
  const time = { value: 0 }
  material.onBeforeRender = () => {
    time.value = performance.now() / 1000
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lavaTime = time
    shader.uniforms.streets = { value: streets }
    const varyings = 'varying vec3 soilPosition; varying vec3 soilNormal; varying float erosion;\n'
    shader.vertexShader =
      'attribute float cutDepth;\n' +
      varyings +
      shader.vertexShader.replace(
        '#include <morphtarget_vertex>',
        '#include <morphtarget_vertex>\n soilPosition=transformed*.25; soilNormal=normal; erosion=cutDepth;',
      )
    shader.fragmentShader =
      'uniform sampler2D streets; uniform float lavaTime;\n' +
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
      // Shade only exposed rock at the base, including the bottoms of caves.
      float heightAboveLava = soilPosition.y * 4. - (${lavaLevel});
      if (heightAboveLava < 2.) {
        vec2 flow = soilPosition.xz * 3.;
        float t = lavaTime * .65;
        flow += .36 * sin(flow.yx * 1.6 + vec2(t, -t));
        float crust = sin(flow.x * 3. + t) + cos(flow.y * 3. + t) + gravel.r * 1.4;
        float vein = 1. - smoothstep(.07, .65, abs(crust));
        vec3 molten = mix(vec3(.9,.045,.002),vec3(1.8,.87,.065),vein);
        float glow = exp(-max(0., heightAboveLava) * 2.5);
        totalEmissiveRadiance += mix(molten, vec3(.68,.052,.004), smoothstep(.0,.14,heightAboveLava)) * glow;
        diffuseColor.rgb *= 1. - .9 * glow;
      }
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
  function vertex(x: number, y: number, z: number, open: boolean) {
    const key = x + '/' + y + '/' + z + '/' + open
    const old = vertices.get(key)
    if (old !== undefined) return old
    const index = positions.length / 3
    vertices.set(key, index)
    positions.push(x, y, z)
    restored.push(x, open ? terrainHeight(x, z) : y, z)
    return index
  }

  function append(id: number) {
    const x = west(id) + 1,
      z = north(id) + 1
    const neighbors = [id - 1, id + stride, id + 1, id - stride]
    const grade = rim.map(([dx, dz]) => terrainHeight(x + dx, z + dz))
    for (let i = 1; i < 8; i += 2) grade[i] = (grade[i - 1] + grade[(i + 1) % 8]) / 2
    for (const { gap, floors, ceilings } of earth.patches(id)) {
      const open = gap.ceiling === Infinity
      const base = vertex(x, gap.floor, z, open)
      const roof = open ? undefined : vertex(x, gap.ceiling, z, false)
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8
        const a = (y: number, moving = open) => vertex(x + rim[i][0], y, z + rim[i][1], moving)
        const b = (y: number, moving = open) => vertex(x + rim[j][0], y, z + rim[j][1], moving)
        indices.push(base, a(floors[i]), b(floors[j]))
        if (roof !== undefined) indices.push(roof, b(ceilings[j]), a(ceilings[i]))

        // Most edges already coincide. Only exposed ledges, such as the
        // roof of a tunnel opening into a shaft, need a vertical face.
        let bottomA = floors[i],
          bottomB = floors[j]
        function wall(left: number, right: number) {
          if (left > bottomA) indices.push(a(left, false), b(right, false), a(bottomA, false))
          if (right > bottomB) indices.push(a(bottomA, false), b(right, false), b(bottomB, false))
        }
        const side = i >> 1
        const next = neighbors[side]
        if (earth.columns.has(next)) {
          // The other tile traverses this same half-edge in reverse.
          const u = (6 + 4 * side - i) % 8,
            v = (u + 7) % 8
          const adjacent = earth.patches(next)
          if (open && adjacent.some(({ gap: g }) => g.ceiling !== Infinity && g.ceiling > gap.floor)) {
            // The shaft floor rises past the fixed cave entrance. Close the
            // exposed edge from below with a pair of inward-facing triangles.
            const lowA = a(floors[i], false),
              lowB = b(floors[j], false)
            const highA = a(floors[i]),
              highB = b(floors[j])
            indices.push(lowA, highB, highA, lowB, highB, lowA)
          }
          for (const other of adjacent) {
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
    const depth = Math.max(0, terrainHeight(positions[i * 3], positions[i * 3 + 2]) - positions[i * 3 + 1])
    depths.push(depth)
    const shade = 1 + Math.min(1, depth * 2) * (0.24 * normals.getY(i) - 0.14)
    colors.push(shade, shade, shade)
  }
  geometry.setAttribute('cutDepth', new T.Float32BufferAttribute(depths, 1))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return geometry
}
