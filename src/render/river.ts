import { north, west, type Earth } from '../shared/earth.ts'
import { rim, waterRim, type Patch } from '../shared/slopes.ts'
import * as T from 'three'
import { bounds, bridges, mapDepth, mapWidth, riverLevel } from '../shared/city.ts'
import { floodRiver, waterHeight } from '../shared/water.ts'
import { Model } from './shapes.ts'

// Each stacked passage has its own free surface. Only reallocate on a
// terrain edit, and stop uploading vertices once the last pool settles.
export function pools(earth: Earth) {
  const faces: Patch[] = []
  const positions: number[] = [],
    indices: number[] = [],
    normals: number[] = []
  let until = -Infinity
  for (const [id, gaps] of earth.columns) {
    if (!gaps.some((g) => g.fullAt !== undefined)) continue
    const x = west(id) + 1,
      z = north(id) + 1
    for (const face of earth.patches(id)) {
      if (face.gap.fullAt === undefined) continue
      until = Math.max(until, face.gap.fullAt)
      faces.push(face)
      const n = positions.length / 3
      positions.push(x, 0, z)
      normals.push(0, 1, 0)
      for (const [i, [dx, dz]] of rim.entries()) {
        positions.push(x + dx, 0, z + dz)
        normals.push(0, 1, 0)
        indices.push(n, n + 1 + i, n + 1 + ((i + 1) % 8))
      }
    }
  }
  const geometry = new T.BufferGeometry()
  const pos = new T.Float32BufferAttribute(positions, 3)
  const depth = new T.BufferAttribute(new Float32Array(pos.count * 2), 2)
  geometry.setAttribute('position', pos)
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('waterDepth', depth)
  geometry.setIndex(indices)
  let settled = false
  function update() {
    if (settled) return
    let n = 0
    function vertex(y: number, floor: number, ceiling: number) {
      pos.setY(n, y)
      depth.setXY(n++, y - floor, ceiling === Infinity ? 1 : ceiling - y)
    }
    for (const face of faces) {
      const { gap, floors, ceilings } = face
      vertex(waterHeight(gap, earth.now), gap.floor, gap.ceiling)
      for (let i = 0; i < 8; i++) vertex(waterRim(face, earth.now, i), floors[i], ceilings[i])
    }
    pos.needsUpdate = depth.needsUpdate = true
    settled = earth.now >= until
  }
  update()
  return { geometry, update }
}

export function river(scene: T.Scene, terrain: T.BufferGeometry) {
  const surface = new T.PlaneGeometry(mapWidth, mapDepth, mapWidth / 2, mapDepth / 2)
  surface.rotateX(-Math.PI / 2)
  surface.translate(bounds.west + mapWidth / 2, riverLevel, bounds.north + mapDepth / 2)
  const land = terrain.getAttribute('position')
  const waterDepth = new T.BufferAttribute(new Float32Array(land.count * 2), 2)
  surface.setAttribute('waterDepth', waterDepth)
  const time = { value: 0 }
  const material = new T.MeshLambertMaterial({
    color: '#32c8ce',
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  })
  material.forceSinglePass = true
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = time
    shader.vertexShader =
      'attribute vec2 waterDepth; varying vec2 waterSpace; varying vec2 bank;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n waterSpace=waterDepth;bank=position.xz;',
      )
    shader.fragmentShader =
      'uniform float time; varying vec2 waterSpace; varying vec2 bank;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float depth=waterSpace.x;
        if(depth<=.001 || waterSpace.y<=.001) discard;
        diffuseColor.a*=mix(.62,1.14,smoothstep(.0,3.,depth));
        vec2 p=bank-vec2(time*1.2,0.);
        float swell=sin(p.x*.47+p.y*.37)+.6*sin(p.y*2.6+time*.9);
        float ripples=sin(p.y*4.1+sin(p.x*.72+time)+swell)+cos(p.y*3.1+p.x*.82+time*.8);
        float foam=1.-smoothstep(.04,.35,depth+.08*ripples);
        diffuseColor.rgb*=mix(vec3(1.48,1.25,1.02),vec3(.52,.74,1.),smoothstep(.1,4.,depth));
        diffuseColor.rgb+=vec3(.35,.42,.4)*(smoothstep(1.8,2.,ripples)+foam);
      `,
      )
  }
  const sheet = new T.Mesh(surface, material)
  sheet.receiveShadow = true
  scene.add(sheet)
  // The river never drains. Replace only opened squares with the rising
  // mesh, to avoid blending two transparent layers at the same height.
  const wet = floodRiver((i) => land.getY(i))
  for (let i = 0; i < land.count; i++) waterDepth.setXY(i, riverLevel - land.getY(i), 1)
  const index = terrain.getIndex()!
  const riverTriangles: number[] = []
  for (let i = 0; i < index.count; i += 3)
    if (wet[index.getX(i)] || wet[index.getX(i + 1)] || wet[index.getX(i + 2)]) riverTriangles.push(i)
  const waterIndex = surface.getIndex()!
  const rising = new T.Mesh(new T.BufferGeometry(), material)
  rising.receiveShadow = true
  rising.frustumCulled = false
  scene.add(rising)
  let updatePools: (() => void) | undefined
  function rebuild(earth: Earth) {
    let count = 0
    for (const i of riverTriangles) {
      if (earth.openFloor(Math.floor(i / 6)) !== undefined) continue
      for (let j = 0; j < 3; j++) waterIndex.setX(count++, index.getX(i + j))
    }
    surface.setDrawRange(0, count)
    waterIndex.addUpdateRange(0, count)
    waterIndex.needsUpdate = true
    const next = pools(earth)
    rising.geometry.dispose()
    rising.geometry = next.geometry
    rising.visible = !!next.geometry.index!.count
    updatePools = next.update
  }
  const crossings = bridges.map(({ x, z, w, d, rail, id }) => {
    const spans = new Model()
    const steel = rail ? '#24505c' : '#ce4935'
    spans.box('#545e67', x, -0.36, z, w, 0.75, d)
    spans.box(rail ? '#71685b' : '#505661', x, 0.023, z, w - 0.15, 0.02, d)
    for (const j of [-8, 0, 8]) {
      const height = (rail ? 7 : 11) * (1 - (j / 22) ** 2)
      spans.box(steel, x, height, z + j, w - 0.36, 0.35, 0.46)
      spans.box('#fff3b9', x, height - 0.19, z + j, rail ? 2 : 4, 0.07, 0.22)
    }
    for (const side of [-1, 1]) {
      const u = x + side * (w / 2 - 0.25)
      spans.box('#273e50', u, -0.48, z, 0.56, 0.96, d)
      spans.box('#ffd58a', u, 0.98, z, 0.22, 0.18, d)
      spans.box(steel, u, 0.52, z, 0.22, 0.12, d)
      for (let j = -d / 2; j <= d / 2; j += 2) spans.box(steel, u, 0.5, z + j, 0.14, 1.1, 0.14)
      if (!rail) {
        spans.box('#d9c8b5', x + side * 9.7, 0.057, z, 3.4, 0.08, d)
        spans.box('#ffc23a', x + side * 0.22, 0.042, z, 0.16, 0.015, d)
        spans.box('#fff4d4', x + side * 5, 0.042, z, 0.13, 0.015, d)
      }
      // Paired tied arches with vertical hangers and masonry abutments.
      const rise = rail ? 7 : 11
      const arch = (j: number) => 0.14 + rise * (1 - (j / 22) ** 2)
      for (let j = -22; j < 22; j += 2) {
        const a = arch(j),
          b = arch(j + 2)
        spans.box(
          steel,
          u,
          (a + b) / 2,
          z + j + 1,
          0.58,
          0.68,
          Math.hypot(2, b - a) + 0.12,
          -Math.atan2(b - a, 2),
        )
        if (j % 4 === 0) spans.box('#354655', u, a / 2, z + j, 0.12, a, 0.12)
      }
      spans.box('#89949a', x, -3.4, z + side * 22, w + 0.8, 6.7, 1.7)
    }
    return { id, mesh: spans.mesh(scene) }
  })
  const spans = new Model()
  // The playable island stands above the sea. Spill over the cliff faces.
  const stride = mapWidth / 2 + 1
  for (const side of [-1, 1]) {
    const x = side < 0 ? bounds.west : bounds.east
    for (let j = 0; j < mapDepth / 2; j++) {
      const i = j * stride + (side < 0 ? 0 : stride - 1)
      const a = land.getY(i),
        b = land.getY(i + stride)
      if (Math.min(a, b) >= riverLevel) continue
      const z = bounds.north + j * 2
      const start = a > riverLevel ? z + (2 * (riverLevel - a)) / (b - a) : z
      const end = b > riverLevel ? z + (2 * (riverLevel - a)) / (b - a) : z + 2
      spans.face(
        j % 3 ? '#42cdda' : '#72e1dd',
        [x, riverLevel, start],
        [x, riverLevel, end],
        [x + side * 4, -16, end],
        [x + side * 4, -16, start],
      )
      spans.box('#d7fff3', x + side * 4, -15.9, (start + end) / 2, 2, 0.25, end - start)
    }
  }
  const falls = spans.mesh(scene, false)
  falls.material = falls.material.clone()
  falls.material.transparent = true
  falls.material.opacity = 0.7
  falls.material.depthWrite = false
  falls.material.forceSinglePass = true
  return (earth: Earth, changed: boolean, night: boolean, winter: boolean) => {
    if (changed) rebuild(earth)
    else updatePools?.()
    for (const { id, mesh } of crossings) mesh.visible = !earth.transit.broken.has(id)
    material.color.setHex(night ? 0x204673 : winter ? 0xa1d9ea : 0x32c8ce)
    time.value = performance.now() / 1000
  }
}
