import { stride as columns, type Earth } from '../shared/earth.ts'
import * as T from 'three'
import { bounds, bridges, mapDepth, mapWidth, riverLevel } from '../shared/city.ts'
import { floodRiver } from '../shared/water.ts'
import { Model } from './shapes.ts'

export function river(scene: T.Scene, terrain: T.BufferGeometry) {
  const surface = new T.PlaneGeometry(mapWidth, mapDepth, mapWidth / 2, mapDepth / 2)
  surface.rotateX(-Math.PI / 2)
  surface.translate(bounds.west + mapWidth / 2, riverLevel, bounds.north + mapDepth / 2)
  const land = terrain.getAttribute('position')
  const waterDepth = new T.BufferAttribute(new Float32Array(land.count), 1)
  surface.setAttribute('waterDepth', waterDepth)
  const time = { value: 0 }
  const material = new T.MeshLambertMaterial({ color: '#32c8ce', side: T.DoubleSide })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = time
    shader.vertexShader =
      'attribute float waterDepth; varying float depth; varying vec2 bank;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n depth=waterDepth;bank=position.xz;',
      )
    shader.fragmentShader =
      'uniform float time; varying float depth; varying vec2 bank;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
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
  // Keep the bank triangles. Their intersection with the terrain clips
  // the water at the exact shoreline as the ground rises or falls.
  const waterIndex = surface.getIndex()!
  const wet = floodRiver((i) => land.getY(i))
  const index = terrain.getIndex()!
  const flooded = new Set<number>()
  function rebuild(earth?: Earth) {
    flooded.clear()
    for (let i = 0; i < land.count; i++) waterDepth.setX(i, riverLevel - land.getY(i))
    if (earth)
      for (const [id, gaps] of earth.columns) {
        const gap = gaps.find((g) => g.floor < riverLevel && g.ceiling > riverLevel)
        if (!gap || !earth.flooded(gap)) continue
        flooded.add(id)
        const i = id + Math.floor(id / columns)
        for (const corner of [i, i + 1, i + columns + 1, i + columns + 2])
          waterDepth.setX(corner, Math.max(waterDepth.getX(corner), riverLevel - gap.floor))
      }
    let count = 0
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i),
        b = index.getX(i + 1),
        c = index.getX(i + 2)
      if (wet[a] || wet[b] || wet[c] || flooded.has(Math.floor(i / 6))) {
        waterIndex.setX(count, a)
        waterIndex.setX(count + 1, b)
        waterIndex.setX(count + 2, c)
        count += 3
      }
    }
    surface.setDrawRange(0, count)
    waterIndex.addUpdateRange(0, count)
    waterIndex.needsUpdate = true
    waterDepth.needsUpdate = true
  }
  rebuild()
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
  spans.mesh(scene)
  return (earth: Earth, changed: boolean, night: boolean, winter: boolean) => {
    if (changed) rebuild(earth)
    for (const { id, mesh } of crossings) mesh.visible = !earth.transit.broken.has(id)
    material.color.setHex(night ? 0x204673 : winter ? 0xa1d9ea : 0x32c8ce)
    time.value = performance.now() / 1000
  }
}
