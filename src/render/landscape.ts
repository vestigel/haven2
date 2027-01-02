import { districts, districtStyle } from './districts.ts'
import { sectionCount, type Transit } from '../shared/transit.ts'
import { column, north, stride, west, type Earth } from '../shared/earth.ts'
import { soilMaterial, tunnelGeometry } from './tunnels.ts'
import { cloudSides, cloudTop, skyClouds } from '../shared/sky.ts'
import * as T from 'three'
import { subway } from './subway.ts'
import { opening } from '../shared/subway.ts'
import { nearRail, underground } from '../shared/railway.ts'
import { footprint } from '../shared/volcano.ts'
import { river } from './river.ts'
import {
  touchesRoad,
  roads,
  bridges,
  riverDepth,
  riverLevel,
  buildings,
  city,
  mapWidth,
  mapDepth,
  railPose,
  railOffset,
  railHeight,
  ground,
  terrainHeight,
  loop,
  railAt,
  wedges,
  buriedRamp,
  bounds,
} from '../shared/map.ts'
import { random, type Point } from '../shared/math.ts'
import { Model, canvas, instances } from './shapes.ts'

export function streetTexture(size: number, map = false) {
  // Both procedural textures read pixels back at startup. Rasterize on the CPU
  // to avoid blocking WebGL behind thousands of pending canvas draw calls.
  const ctx = canvas(size, size, { willReadFrequently: true }),
    rng = random(5841)
  ctx.scale(size / mapWidth, size / mapDepth)
  ctx.translate(-bounds.west, -bounds.north)
  function rect(c: string, x: number, z: number, w: number, d: number) {
    ctx.fillStyle = c
    ctx.fillRect(x, z, w, d)
  }
  if (map) {
    for (const d of districts) rect(d.map, d.west, d.north, d.east - d.west, d.south - d.north)
  } else {
    // Interpolate grass across district boundaries, including the river banks.
    const grass = canvas(48, 48)
    for (const [i, d] of districts.entries()) {
      grass.fillStyle = d.grass
      grass.fillRect((i % 2) * 24, Math.floor(i / 2) * 24, 24, 24)
    }
    const span = 16 * grass.canvas.width
    ctx.drawImage(grass.canvas, districts[0].east - span / 2, districts[0].south - span / 2, span, span)
  }
  for (let z = bounds.north; z < bounds.south; z += 0.25)
    rect(map ? '#807361' : '#f3d694', 32 + Math.sin(z * 0.08) * 1.4, z, 66, 0.29)

  const asphalt = map ? '#25313c' : '#515660'
  const width = city.east - city.west,
    depth = city.south - city.north
  // The base river channel and side basins are visible at both map scales.
  for (let x = bounds.west; x < bounds.east; x += 0.5)
    for (let z = -342; z < -262; z += 0.5) {
      const depth = riverDepth(x, z)
      if (depth > 0) rect(map ? (depth > -riverLevel ? '#25aebe' : '#66c7bd') : '#d5bf82', x, z, 0.74, 0.74)
    }
  function stroke(path: number[][], color: string, size: number, offset = 0, dash: number[] = []) {
    ctx.beginPath()
    for (let i = 1; i < path.length; i++) {
      const [x, z] = path[i - 1],
        [u, v] = path[i]
      const scale = offset / Math.hypot(u - x, v - z)
      const dx = (z - v) * scale,
        dz = (u - x) * scale
      ctx.lineTo(x + dx, z + dz)
      ctx.lineTo(u + dx, v + dz)
    }
    ctx.lineWidth = size
    ctx.strokeStyle = color
    ctx.setLineDash(dash)
    ctx.stroke()
  }
  // The pavement is painted onto the land. Mask out both types of crossing
  // so the freestanding deck is all that spans the sandy riverbed.
  ctx.save()
  if (!map) {
    ctx.beginPath()
    ctx.rect(bounds.west, bounds.north, mapWidth, mapDepth)
    for (const b of bridges) {
      const width = b.rail ? b.w : 24.4
      ctx.rect(b.x - width / 2, b.z - b.d / 2, width, b.d)
    }
    ctx.clip('evenodd')
  }
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const d of districts) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(d.west, d.north, d.east - d.west, d.south - d.north)
    ctx.clip()
    for (const road of roads) stroke(road, map ? '#748188' : d.paving, 24)
    ctx.restore()
  }
  for (const b of buildings) {
    const style = districtStyle(b)
    ctx.fillStyle = map ? (b.floors >= 10 ? style.marker : style.marker + '80') : style.paving
    ctx.beginPath()
    const pad = map ? 0 : 1
    ctx.roundRect(b.x - b.w / 2 - pad, b.z - b.d / 2 - pad, b.w + 2 * pad, b.d + 2 * pad, b.radius + pad)
    ctx.fill()
  }
  for (const road of roads) {
    stroke(road, asphalt, 16)
    if (map) continue
    ctx.lineCap = 'butt'
    for (const side of [-1, 1]) {
      stroke(road, '#ebad36', 0.15, 0.21 * side)
      stroke(road, '#f6ecdb', 0.14, 5.04 * side)
      stroke(road, '#454b52', 0.28, 7.86 * side)
      for (const u of [1.7, 3.45]) stroke(road, '#494f59', 0.55, u * side)
      stroke(road, '#eee5d4', 2.74, 6.43 * side, [0.11, 7.09])
      stroke(road, '#eae6d7', 0.2, 8.1 * side)
      stroke(road, '#d9503a', 0.2, 8.1 * side, [1.4, 5.8])
      stroke(road, '#aaa699', 0.08, 10 * side)
      stroke(road, '#aaa699', 3.6, 10 * side, [0.06, 2])
    }
    ctx.lineCap = 'round'
  }
  ctx.setLineDash([])
  for (const [[x, top], [u, bottom]] of roads) {
    if (x !== u) continue
    for (const [[left, z], [right, v]] of roads) {
      if (z !== v || left > x || right < x || top > z || bottom < z) continue
      ctx.save()
      ctx.translate(x, z)
      rect(asphalt, -8.1, -8.1, 16.2, 16.2)
      if (!map)
        for (const present of [z < bottom, x > left, z > top, x < right]) {
          if (present) {
            rect(asphalt, -7.78, 7.7, 15.56, 3.3)
            for (let i = 0; i < 14; i++) rect('#e7e6de', -7.35 + i * 1.08, 8.03, 0.55, 2.38)
            rect('#e7e6de', 0.2, 10.87, 7.62, 0.24)
          }
          ctx.rotate(Math.PI / 2)
        }
      ctx.restore()
    }
  }
  if (map)
    for (const b of bridges) {
      rect('#efc9a0', b.x - b.w / 2, b.z - b.d / 2, b.w, b.d)
      rect(asphalt, b.x - b.w / 2 + 1.5, b.z - b.d / 2, b.w - 3, b.d)
    }
  for (let t = 0; t < loop; t += 0.9) {
    const a = railAt(t)
    if (underground(t) && (!map || t % 9 > 5)) continue
    ctx.save()
    ctx.translate(a.x, a.z)
    ctx.rotate(a.yaw)
    rect(map ? '#f7b54a' : '#7f7565', map ? -1 : -2.28, -0.57, map ? 2 : 4.56, 1.19)
    ctx.restore()
  }
  ctx.restore()
  if (!map) {
    for (let i = 0; i < 46000; i++) {
      const x = rng() * (width + 80) + city.west - 40,
        z = rng() * (depth + 100) + city.north - 50
      rect(rng() > 0.5 ? '#ffffff11' : '#16131c13', x, z, 0.14 + rng() * 0.6, 0.12)
    }
    const pixels = ctx.getImageData(0, 0, size, size)
    for (let i = 0; i < pixels.data.length; i += 4) {
      const n = (rng() - 0.5) * 13
      pixels.data[i] += n
      pixels.data[i + 1] += n
      pixels.data[i + 2] += n
    }
    ctx.putImageData(pixels, 0, 0)
  }
  if (map) {
    ctx.strokeStyle = '#ecd5a5'
    ctx.lineWidth = 2
    ctx.strokeRect(bounds.west, bounds.north, mapWidth, mapDepth)
  }
  return ctx.canvas
}

// A seamless four-metre bed of fine earth and angular gravel, generated once.
function gravelTexture() {
  const ctx = canvas(512, 512, { willReadFrequently: true }),
    rng = random(8261)
  ctx.fillStyle = '#835b40'
  ctx.fillRect(0, 0, 512, 512)
  const soil = ctx.getImageData(0, 0, 512, 512)
  for (let i = 0; i < soil.data.length; i += 4) {
    const n = (rng() - 0.5) * 62
    for (let k = 0; k < 3; k++) soil.data[i + k] += n
  }
  ctx.putImageData(soil, 0, 0)
  const stone = ['#a28162', '#635044', '#bc9e7a', '#77665a', '#8d7762', '#584638']
  for (let i = 0; i < 5800; i++) {
    const x = rng() * 512,
      y = rng() * 512,
      r = 1 + rng() ** 4 * 9
    const color = stone[Math.floor(rng() * stone.length)]
    const a = rng() * Math.PI
    for (const u of [x, x < 256 ? x + 512 : x - 512])
      for (const v of [y, y < 256 ? y + 512 : y - 512]) {
        if (u < -12 || v < -12 || u > 524 || v > 524) continue
        ctx.save()
        ctx.translate(u, v)
        ctx.rotate(a)
        ctx.beginPath()
        ctx.moveTo(-r, 0)
        ctx.lineTo(-0.4 * r, -0.65 * r)
        ctx.lineTo(0.64 * r, -0.5 * r)
        ctx.lineTo(r, 0.25 * r)
        ctx.lineTo(0.18 * r, 0.64 * r)
        ctx.closePath()
        ctx.fillStyle = color
        ctx.strokeStyle = '#392418a0'
        ctx.stroke()
        ctx.fill()
        ctx.restore()
      }
  }
  const texture = new T.CanvasTexture(ctx.canvas)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.colorSpace = T.SRGBColorSpace
  return texture
}

// A distant tile uses the same height, normal and texture buffers. Keep every
// vertex along its outside edge so it joins a detailed neighbour without cracks.
const tileSize = 64
const cells = tileSize / 2
export function distantTile(first: number, stride: number) {
  const indices: number[] = []
  for (let z = 0; z < cells; z += 4) {
    for (let x = 0; x < cells; x += 4) {
      const corner = first + z * stride + x
      const centre = corner + 2 * stride + 2
      const edge = (start: number, dir: number, boundary: boolean) => {
        const step = boundary ? 1 : 4
        for (let t = 0; t < 4; t += step) indices.push(centre, start + t * dir, start + (t + step) * dir)
      }
      edge(corner, stride, x === 0)
      edge(corner + 4 * stride, 1, z === cells - 4)
      edge(corner + 4 * stride + 4, -stride, x === cells - 4)
      edge(corner + 4, -1, z === 0)
    }
  }
  return new T.Uint32BufferAttribute(indices, 1)
}
export function landscape(scene: T.Scene, low: boolean) {
  const map = new T.CanvasTexture(streetTexture(low ? 2048 : 4096))
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = low ? 1 : 4
  const terrain = new T.PlaneGeometry(mapWidth, mapDepth, mapWidth / 2, mapDepth / 2)
  terrain.rotateX(-Math.PI / 2)
  terrain.translate(bounds.west + mapWidth / 2, 0, bounds.north + mapDepth / 2)
  const geometry = terrain
  const pos = geometry.getAttribute('position')
  // Tiles share their vertex buffers but have independent bounds and indices.
  const columns = mapWidth / tileSize,
    rows = mapDepth / tileSize
  const tiles = Array.from({ length: columns * rows }, () => [] as number[])
  const index = geometry.getIndex()!
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2)
    const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3
    const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3
    if (opening(x, z)) continue
    tiles[
      Math.floor((z - bounds.north) / tileSize) * columns + Math.floor((x - bounds.west) / tileSize)
    ].push(a, b, c)
  }

  for (let i = 0; i < pos.count; i++) pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)))
  geometry.computeVertexNormals()
  const updateRiver = river(scene, geometry)
  const mat = new T.MeshLambertMaterial({ map })
  const ice = { value: false }
  const gravel = gravelTexture()
  const dirt = soilMaterial(gravel, map)
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.ice = ice
    shader.uniforms.gravel = { value: gravel }
    shader.fragmentShader =
      'uniform bool ice; uniform sampler2D gravel;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
   #include <map_fragment>
   vec2 city=vec2(vMapUv.x*${mapWidth}. + ${bounds.west}.,${bounds.south}.-vMapUv.y*${mapDepth}.);
   if(ice){
     // The glaze follows the actual terrain, with fine fissures in world space.
     vec2 uv=city*.32;
     vec2 lines=abs(fract(mat2(.83,.55,-.68,.73)*uv+.065*sin(uv.yx*4.))-.5);
     float split=1.-smoothstep(.001,.009,min(lines.x,lines.y));
     float fleck=texture2D(gravel,city*.07).r;
     float sheen=pow(1.-abs(normalize(vViewPosition).y),3.);
     vec3 glaze=vec3(.24,.55,.82)+vec3(.33,.3,.18)*(split*.65+fleck+sheen*.38);
     diffuseColor.rgb=mix(diffuseColor.rgb,glaze,.75);
   }`,
      )
  }
  const levels = tiles.map((indices, i) => {
    const tile = new T.BufferGeometry()
    tile.attributes = geometry.attributes
    tile.setIndex(indices)
    const col = i % columns,
      row = Math.floor(i / columns)
    const center = new T.Vector3(
      bounds.west + (col + 0.5) * tileSize,
      12,
      bounds.north + (row + 0.5) * tileSize,
    )
    tile.boundingSphere = new T.Sphere(center, 55)
    const first = cells * (row * (stride + 1) + col)
    const near = tile.index!
    const far =
      indices.length === cells * cells * 6 && center.z > -224 ? distantTile(first, stride + 1) : near
    const mesh = new T.Mesh(tile, mat)
    mesh.receiveShadow = true
    scene.add(mesh)
    let cut: T.BufferAttribute | undefined
    let tunnel: T.Mesh | undefined
    function rebuild(earth: Earth) {
      const ids: number[] = []
      for (let j = 0; j < cells; j++)
        for (let k = 0; k < cells; k++) {
          const id = (row * cells + j) * stride + col * cells + k
          if (earth.columns.has(id)) ids.push(id)
        }
      if (tunnel) {
        tunnel.geometry.dispose()
        scene.remove(tunnel)
        tunnel = undefined
      }
      if (!ids.length) return
      tunnel = new T.Mesh(tunnelGeometry(earth, ids), dirt)
      tunnel.receiveShadow = true
      tunnel.castShadow = true
      scene.add(tunnel)
      cut ??= near.clone()
      let count = 0
      // The original mesh already omits the subway entrances. Discard
      // only the street triangles where a passage reaches daylight.
      for (let j = 0; j < indices.length; j += 3) {
        const a = indices[j],
          b = indices[j + 1],
          c = indices[j + 2]
        const id = column(
          Math.min(pos.getX(a), pos.getX(b), pos.getX(c)),
          Math.min(pos.getZ(a), pos.getZ(b), pos.getZ(c)),
        )
        if (earth.openFloor(id) !== undefined) continue
        cut.setX(count, a)
        cut.setX(count + 1, b)
        cut.setX(count + 2, c)
        count += 3
      }
      cut.needsUpdate = true
      tile.setDrawRange(0, count)
    }
    function draw(player: Point, lift: number) {
      if (tunnel) {
        tunnel.morphTargetInfluences![0] = lift
        tile.index = cut!
        return
      }
      tile.setDrawRange(0, Infinity)
      const distanceSq = (center.x - player.x) ** 2 + (center.z - player.z) ** 2
      tile.index = distanceSq > (low ? 145 : 210) ** 2 ? far : near
    }
    return { rebuild, draw }
  })
  // Leave the island interior empty. A continuous ocean plane would slice
  // through every deep shaft at sea level.
  const ocean = new T.MeshBasicMaterial({
    color: '#28c4cf',
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  })
  function sea(x: number, z: number, w: number, d: number) {
    const water = new T.Mesh(new T.PlaneGeometry(w, d), ocean)
    water.rotation.x = -Math.PI / 2
    water.position.set(x, -16, z)
    scene.add(water)
  }
  for (const sign of [-1, 1]) {
    sea((sign < 0 ? bounds.west : bounds.east) + sign * 800, 0, 1600, 3200)
    sea(bounds.west + mapWidth / 2, (sign < 0 ? bounds.north : bounds.south) + sign * 800, mapWidth, 1600)
  }
  cliffs(scene)
  const rng = random(87654),
    waves = new Model()
  for (let i = 0; i < 640; i++) {
    const x = 60 + rng() * 140,
      z = -190 + rng() * 380,
      length = 1 + rng() * 7
    waves.face(
      i % 2 ? '#83e3e6' : '#4cdae3',
      [x, -15.95, z],
      [x, -15.95, z + length],
      [x + 0.17, -15.95, z + length],
      [x + 0.17, -15.95, z],
    )
  }
  waves.mesh(scene, false)
  const ramps = wedges.map(({ x, z, w, height: h, d, base: y }) => {
    const m = new Model()
    const s = Math.atan2(h, d),
      length = Math.hypot(d, h)
    m.box('#313944', x, y + h * 0.5 - 0.09, z, w, 0.2, length, s)
    for (const k of [-1, 1]) {
      m.box('#ffab1b', x + w * 0.47 * k, y + h * 0.5, z, 0.25, 0.05, length, s)
      m.face(
        '#2c3743',
        [x + (k * w) / 2, y, z - d / 2],
        [x + (k * w) / 2, y + h, z - d / 2],
        [x + (k * w) / 2, y, z + d / 2],
      )
    }
    m.box('#2e3443', x, y + h / 2, z - d / 2, w, h, 0.15)
    for (let i = 1; i < 4; i++) {
      const a = z + d * (i * 0.2 - 0.5),
        b = y + h * (1 - i * 0.2) + 0.046
      for (const k of [-1, 1]) {
        const u = x + k * w * 0.34
        m.face(
          '#ffbb25',
          [x, b, a],
          [u, b - h * 0.1, a + d * 0.1],
          [u, b - h * 0.16, a + d * 0.16],
          [x, b - h * 0.06, a + d * 0.06],
        )
      }
    }
    return m.mesh(scene, false)
  })
  const updateStation = subway(scene)
  const updateRail = rail(scene)
  let transitRevision = -1
  const { clouds, updateBushes } = scenery(scene)
  let previous: Earth | undefined
  let volcanoes: Earth['volcanoes'] | undefined
  return (earth: Earth, player: Point, night = false, winter = false) => {
    ice.value = winter
    clouds.visible = !night
    ocean.color.setHex(night ? 0x101537 : winter ? 0x92c7e3 : 0x28c4cf)
    const transitChanged = previous?.transit !== earth.transit || transitRevision !== earth.transit.revision
    if (transitChanged) {
      transitRevision = earth.transit.revision
      updateStation(earth.transit.stationOpen)
      updateRail(earth.transit)
    }
    const mountainsChanged = volcanoes !== earth.volcanoes
    if (mountainsChanged) {
      volcanoes = earth.volcanoes
      for (const [i, ramp] of ramps.entries()) ramp.visible = !buriedRamp(earth, wedges[i])
    }
    const changed = previous !== earth || !!earth.changed.size
    if (changed || mountainsChanged) updateBushes(earth)
    if (changed) {
      const dirty = new Set<number>()
      function mark(id: number) {
        dirty.add(
          Math.floor((north(id) - bounds.north) / tileSize) * columns +
            Math.floor((west(id) - bounds.west) / tileSize),
        )
      }
      if (previous !== earth) {
        if (previous) for (const id of previous.columns.keys()) mark(id)
        for (const id of earth.columns.keys()) mark(id)
      } else {
        for (const id of earth.changed) {
          // A shared corner can also change the diagonally adjacent tile.
          for (let j = -stride; j <= stride; j += stride)
            for (let i = -1; i <= 1; i++) if (earth.columns.has(id + i + j)) mark(id + i + j)
        }
      }
      for (const i of dirty) levels[i].rebuild(earth)
      earth.changed.clear()
      previous = earth
    }
    for (const level of levels) level.draw(player, earth.lift)
    updateRiver(earth, changed, night, winter)
    return changed || transitChanged
  }
}
// Vertical coastal rock faces meet the final terrain vertices exactly. A low,
// striped guardrail marks the solid perimeter without concealing the drop.
function cliffs(scene: T.Scene) {
  const { west, east, north, south } = bounds
  const rng = random(777)
  for (const [x1, z1, x2, z2] of [
    [west, north, east, north],
    [east, north, east, south],
    [east, south, west, south],
    [west, south, west, north],
  ]) {
    const dx = Math.sign(x2 - x1),
      dz = Math.sign(z2 - z1)
    const len = Math.abs(x2 - x1) + Math.abs(z2 - z1)
    // Keep each stretch of cliff and guardrail independently frustum-cullable.
    let side = new Model()
    for (let n = 0; n < len; n += 2) {
      const x = x1 + n * dx,
        z = z1 + n * dz,
        u = x + dx * 2,
        v = z + dz * 2
      const a = ground(x, z),
        b = ground(u, v)
      const stone = ['#705955', '#81625a', '#896957', '#856559'][Math.floor(rng() * 4)]
      const r = 1 + rng() * 2
      side.face(stone, [x, a, z], [u, b, v], [u + dz * r, -17, v - dx * r], [x + dz * r, -17, z - dx * r])
      side.face('#544b4a', [x, a, z], [u, b, v], [u, -17, v], [x, -17, z])
      side.face(
        n % 8 ? '#bf976d' : '#cba679',
        [x, a + 0.02, z],
        [u, b + 0.02, v],
        [u + dz * 0.22, b - 1.1, v - dx * 0.22],
        [x + dz * 0.22, a - 1.1, z - dx * 0.22],
      )
      const slope = Math.atan2(b - a, 2),
        rot = -Math.atan2(dz, dx)
      if (Math.min(a, b) > riverLevel) {
        side.box('#38404a', x, a + 0.42, z, 0.2, 0.9, 0.2)
        side.box(
          n % 4 ? '#ffd055' : '#35343a',
          x + dx,
          (a + b) * 0.5 + 0.65,
          z + dz,
          Math.hypot(2, b - a),
          0.34,
          0.21,
          0,
          rot,
          slope,
        )
      }
      if ((n + 2) % 96 === 0 || n + 2 >= len) {
        side.mesh(scene, false)
        side = new Model()
      }
    }
  }
}
export function rail(scene: T.Scene) {
  // Both ends of every rail share the exact section with their neighbours,
  // including across mesh boundaries and at the closing seam.
  const count = sectionCount * 4,
    step = loop / count
  const sections = Array.from({ length: count }, (_, i) => {
    const p = railPose(i * step, step)
    const point = (u: number, h: number): [number, number, number] => [
      p.x + u * Math.cos(p.yaw),
      p.y + u * Math.tan(p.roll) + h,
      p.z + u * Math.sin(p.yaw),
    ]
    const rails = [-railOffset, railOffset].map((u) => [
      point(u - 0.085, 0.06),
      point(u - 0.085, railHeight),
      point(u + 0.085, railHeight),
      point(u + 0.085, 0.06),
    ])
    return { p, rails }
  })
  const chunks: ((transit: Transit) => void)[] = []
  for (let start = 0; start < count; start += 60) {
    const track = new Model()
    for (let i = start; i < Math.min(count, start + 60); i++) {
      const { p, rails } = sections[i]
      track.box(
        '#634536',
        p.x,
        p.y + 0.055,
        p.z,
        3.68 / Math.cos(p.roll),
        0.14,
        0.26,
        p.pitch,
        -p.yaw,
        p.roll,
      )
      for (const [side, a] of rails.entries()) {
        const b = sections[(i + 1) % count].rails[side]
        for (let k = 0; k < 3; k++)
          track.face(k === 1 ? '#b2b8be' : '#464652', a[k], a[k + 1], b[k + 1], b[k])
      }
    }
    // Keep the intact vertex buffer and one draw call per chunk. A break
    // removes the matching sleepers and both rails from the index together.
    const geometry = track.mesh(scene, false).geometry
    const index = geometry.getIndex()!
    const intact = index.array.slice()
    const length = Math.min(count - start, 60) / 4
    const size = index.count / length
    let last = 0
    chunks.push((transit) => {
      let mask = 0
      for (let j = 0; j < length; j++) if (transit.missing(start / 4 + j)) mask |= 1 << j
      if (mask === last) return
      last = mask
      let n = 0
      for (let j = 0; j < length; j++) {
        if (mask & (1 << j)) continue
        index.array.set(intact.subarray(j * size, (j + 1) * size), n)
        n += size
      }
      geometry.setDrawRange(0, n)
      index.needsUpdate = true
    })
  }
  return (transit: Transit) => {
    for (const update of chunks) update(transit)
  }
}
export function scenery(scene: T.Scene) {
  const rng = random(195)
  const islands = new Model()
  // Distant islands and trading port outside the playable shoreline.
  for (let i = 0; i < 105; i++) {
    const a = i * 0.36,
      r = Math.hypot(mapWidth, mapDepth) / 2 + 120 + rng() * 110,
      h = 28 + rng() * 114
    const x = Math.sin(a) * r + (bounds.west + bounds.east) / 2,
      z = Math.cos(a) * r + (bounds.north + bounds.south) / 2
    islands.cyl(i % 2 ? '#559189' : '#669998', x, h * 0.4 - 13, z, 85, h, 0, 0, 7, 0.21)
  }
  islands.mesh(scene, false)
  const skyline = new Model()
  for (let i = 0; i < 58; i++) {
    const x = rng() * 280 - 247,
      z = bounds.north - 48 - rng() * 70,
      w = 11 + rng() * 19,
      h = rng() * 75 + 25
    const glass = ['#3b8b9f', '#49778c', '#59acc4', '#5e8799'][i % 4]
    skyline.box(glass, x, h / 2, z, w, h, w)
    for (let y = 2; y < h; y += 4.5) {
      const u = w / 2 + 0.2
      skyline.face(
        '#9fced6',
        [x - u, y, z + u],
        [x + u, y, z + u],
        [x + u, y + 0.6, z + u],
        [x - u, y + 0.6, z + u],
      )
    }
    skyline.box('#dfe8ed', x, h, z, w + 1, 1.6, w + 1)
    skyline.box('#7893a4', x, h + 2, z, w * 0.55, 4, w * 0.55)
    for (const k of [-1, 1]) skyline.box('#d0ddd9', x + (k * w) / 2, h / 2, z, 0.9, h, w + 0.77)
  }
  skyline.mesh(scene, false)
  const b = new Model()
  for (let i = 0; i < 5; i++)
    b.cyl(
      ['#66bb43', '#3b993f', '#8bca48'][i % 3],
      Math.sin(i * 2) * 0.55,
      0.38,
      Math.cos(i * 2) * 0.55,
      0.7,
      0.76 + i * 0.09,
      0,
      0,
      7,
      0.52,
    )
  const bushes: (Point & { scale: number })[] = []
  for (let i = 0; i < 98; i++) {
    const z = rng() * 210 - 100,
      x = 14 + rng() * 8
    if (!touchesRoad(x, z, 0, 0) && !nearRail(x, z, 1)) bushes.push({ x, z, y: 0, scale: 0.5 + rng() * 0.65 })
  }
  const shrubs = instances(scene, b, bushes)
  const roots = bushes.map(({ x, z }) => column(x, z))
  const intact = shrubs.instanceMatrix.array.slice()
  shrubs.computeBoundingSphere()
  // Keep one draw call. Covered tunnels leave the roots intact, and a
  // fresh terrain snapshot restores the original poses after Earth Rise.
  function updateBushes(earth: Earth) {
    shrubs.count = 0
    for (const [i, id] of roots.entries()) {
      if (earth.openFloor(id) !== undefined) continue
      if (earth.volcanoes.some((v) => v.cleared && footprint(v, { ...bushes[i], w: 1, d: 1 }))) continue
      shrubs.instanceMatrix.array.set(intact.subarray(i * 16, i * 16 + 16), shrubs.count++ * 16)
    }
    shrubs.instanceMatrix.needsUpdate = true
  }
  const clouds = new Model()
  for (const { x, y, z, r, h } of skyClouds) clouds.cyl('#fffafa', x, y, z, r, h, 0, 0, cloudSides, cloudTop)
  const cloudMesh: T.Mesh = clouds.mesh(scene, false)
  cloudMesh.material = new T.MeshBasicMaterial({ color: '#fffdf6', fog: false })
  return { clouds: cloudMesh, updateBushes }
}
