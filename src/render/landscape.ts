import * as T from 'three'
import {
  avenues,
  buildings,
  coast,
  ground,
  loop,
  railAt,
  wedges,
  bounds,
  streets,
  type Crater,
} from '../shared/map.ts'
import { random } from '../shared/math.ts'
import { Model, canvas, instances } from './shapes.ts'

export function streetTexture(size: number, map = false) {
  const ctx = canvas(size, size),
    rng = random(5841)
  ctx.scale(size / 512, size / 512)
  ctx.translate(320, 256)
  function rect(c: string, x: number, z: number, w: number, d: number) {
    ctx.fillStyle = c
    ctx.fillRect(x, z, w, d)
  }
  rect(map ? '#36565a' : '#92bf65', -320, -256, 512, 512)
  for (let z = -256; z < 256; z += 0.25) {
    rect(map ? '#807361' : '#f3d694', 32 + Math.sin(z * 0.08) * 1.4, z, 66, 0.29)
    rect(map ? '#29869b' : '#eccf9d', coast + 1, z, 163, 0.29)
  }
  for (const x of streets) rect('#cccac0', x - 12, -100, 24, 202)
  for (const z of avenues) rect('#cccac0', -170, z - 12, 200, 24)
  for (const b of buildings) {
    rect('#c3bdad', b.x - b.w / 2 - 1, b.z - b.d / 2 - 1, b.w + 2, b.d + 2)
    if (map) rect('#4c5963', b.x - b.w / 2, b.z - b.d / 2, b.w, b.d)
  }
  if (!map) {
    for (const x of streets)
      for (const side of [-1, 1]) {
        for (let z = -100; z < 102; z += 2) {
          rect('#aaa699', x + side * 10 - 2, z, 4, 0.043)
          rect('#aaa699', x + side * 10, z, 0.045, 2)
        }
      }
    for (const z of avenues)
      for (let x = -170; x < 30; x += 2)
        for (const side of [-1, 1]) rect('#aaa699', x, z + side * 10 - 2, 0.052, 4)
  }
  function road(x: number, z: number, len: number, rot: number) {
    ctx.save()
    ctx.translate(x, z)
    ctx.rotate(rot)
    rect(map ? '#28323e' : '#515660', -8, 0, 16, len)
    for (const side of [-1, 1]) {
      rect('#ebad36', side * 0.2 - 0.063, 0, 0.126, len)
      rect('#f6ecdb', side * 5.04, 0, 0.11, len)
      rect('#454b52', side * 7.86 - 0.14, 0, 0.28, len)
      if (!map) {
        rect('#444954', side * 1.7 - 0.28, 0, 0.56, len)
        rect('#444954', side * 3.45 - 0.28, 0, 0.56, len)
        for (let t = 1; t < len; t += 7.2) {
          rect('#eee5d4', side * 5.04, t, 0.15, 3.5)
          rect('#eee5d4', side > 0 ? 5.06 : -7.8, t, 2.74, 0.095)
          rect('#eae6d7', side * 8.07 - 0.1, t, 0.2, 7)
          rect('#d9503a', side * 8.1 - 0.1, t, 0.2, 1.4)
        }
      }
    }
    ctx.restore()
  }
  for (const x of streets) road(x, -150, 300, 0)
  for (const z of avenues) road(-195, z, 221, -Math.PI / 2)
  for (const x of streets)
    for (const z of avenues) {
      ctx.save()
      ctx.translate(x, z)
      rect('#505660', -8.1, -8.1, 16.2, 16.2)
      for (let side = 0; side < 4; side++) {
        rect('#505660', -7.78, 7.7, 15.56, 3.3)
        for (let i = 0; i < 14; i++) rect('#e7e6de', -7.35 + i * 1.08, 8.03, 0.55, 2.38)
        rect('#e7e6de', 0.2, 10.87, 7.62, 0.24)
        ctx.rotate(Math.PI / 2)
      }
      ctx.restore()
    }
  for (let t = 0; t < loop; t += 0.9) {
    const a = railAt(t)
    ctx.save()
    ctx.translate(a.x, a.z)
    ctx.rotate(a.yaw)
    rect(map ? '#f7b54a' : '#7f7565', map ? -1 : -2.28, -0.57, map ? 2 : 4.56, 1.19)
    ctx.restore()
  }
  if (!map) {
    for (let i = 0; i < 28000; i++) {
      const x = rng() * 260 - 202,
        z = rng() * 270 - 130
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
    const { west, north, south, east } = bounds
    ctx.beginPath()
    ctx.rect(-320, -256, 512, 512)
    ctx.rect(west, north, east - west, south - north)
    ctx.fillStyle = '#29869b'
    ctx.fill('evenodd')
    ctx.strokeStyle = '#ecd5a5'
    ctx.lineWidth = 2
    ctx.strokeRect(west, north, east - west, south - north)
  }
  return ctx.canvas
}
export function landscape(scene: T.Scene, low: boolean) {
  const map = new T.CanvasTexture(streetTexture(low ? 2048 : 4096))
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = low ? 1 : 4
  const terrain = new T.PlaneGeometry(512, 512, 256, 256)
  terrain.rotateX(-Math.PI / 2)
  terrain.translate(-64, 0, 0)
  const geometry = terrain
  const pos = geometry.getAttribute('position')
  // Tiles share their vertex buffers but have independent bounds and indices.
  const tiles = Array.from({ length: 64 }, () => [] as number[])
  const index = geometry.getIndex()!
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2)
    const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3
    const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3
    if (x < bounds.west || x > bounds.east || z < bounds.north || z > bounds.south) continue
    if (Math.abs(x + 212) < 4 && Math.abs(Math.abs(z - 35) - 55) < 5) continue
    tiles[Math.floor((z + 256) / 64) * 8 + Math.floor((x + 320) / 64)].push(a, b, c)
  }

  const colors = new T.BufferAttribute(new Float32Array(pos.count * 3), 3)
  geometry.setAttribute('color', colors)
  let old: Crater[] = []
  const rebuild = (craters: Crater[]) => {
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i)
      const h = ground(x, z, craters)
      pos.setY(i, h)
      const t = Math.max(0.12, 1 - (ground(x, z) - h) * 0.68)
      colors.setXYZ(i, t, t ** 1.55, t * t)
    }
    pos.needsUpdate = colors.needsUpdate = true
    geometry.computeVertexNormals()
  }
  rebuild([])
  const mat = new T.MeshLambertMaterial({ map, vertexColors: true })
  // Add road paint in world units so lane markings stay crisp underfoot.
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
   #include <map_fragment>
   vec2 city=vec2(vMapUv.x*512.-320.,256.-vMapUv.y*512.);
   vec2 dx=abs(mod(city-vec2(0.,32.)+vec2(26.5,28.),vec2(53.,56.))-vec2(26.5,28.));
   if(city.x>-167. && city.x<8. && dx.y>12. && abs(city.y)<100. && abs(city.y+46.)>3.) {
    float u=dx.x;
    if(u<7.65){
     float noise=fract(52.982*fract(dot(floor(city*41.),vec2(.06711,.005837))));
     vec3 asphalt=vec3(.084,.096,.118)+vec3(noise*.019);
     asphalt*=1.-.086*(1.-smoothstep(.0,.54,min(abs(u-1.7),abs(u-3.45))));
     vec3 lines=mix(asphalt,vec3(.95,.46,.044),1.-smoothstep(.051,.077,abs(u-.19)));
     lines=mix(lines,vec3(.794,.8,.77),1.-smoothstep(.04,.065,abs(u-5.08)));
     if(u>5.08 && u<7.65 && mod(city.y+99.,7.2)<.11)lines=vec3(.76,.74,.69);
     diffuseColor.rgb=mix(diffuseColor.rgb,lines*vColor.rgb,1.-smoothstep(18.,36.,length(vViewPosition)));
    }
   }`,
    )
  }
  for (const [i, indices] of tiles.entries()) {
    if (!indices.length) continue
    const tile = new T.BufferGeometry()
    tile.attributes = geometry.attributes
    tile.setIndex(indices)
    tile.boundingSphere = new T.Sphere(
      new T.Vector3((i % 8) * 64 - 288, 10, Math.floor(i / 8) * 64 - 224),
      55,
    )
    const mesh = new T.Mesh(tile, mat)
    mesh.receiveShadow = true
    scene.add(mesh)
  }
  const water = new T.Mesh(new T.PlaneGeometry(1800, 1800), new T.MeshBasicMaterial({ color: '#28c4cf' }))
  water.rotation.x = -Math.PI / 2
  water.position.set(0, -16, 0)
  cliffs(scene)
  scene.add(water)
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
  const m = new Model()
  for (const { x, z, w, height: h, d, base: y } of wedges) {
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
  }
  // Cutaway tunnel. The plateau is drawn only from above.
  m.box('#353e4b', -212, -0.198, 35, 10, 0.38, 126)
  for (const side of [-1, 1]) {
    m.box('#555260', -212 + side * 5.1, 4, 35, 0.5, 8, 114)
    const z = 35 + side * 56.4
    m.box('#949292', -212, 11, z - side * 3.5, 12, 8, 8.5)
    m.box('#ecbb5d', -212, 7.3, z + side * 0.85, 10, 0.5, 0.22)
    for (const k of [-1, 1]) m.box('#999999', -212 + k * 5.8, 4, z, 1.8, 8, 1.7)
  }
  m.box('#292934', -212, 7.8, 35, 10.2, 0.8, 113)
  for (let i = 0; i < 15; i++) m.box('#ffe8a6', -212, 7.35, -19 + 7.7 * i, 2, 0.22, 0.48)
  m.mesh(scene, false)
  rail(scene)
  scenery(scene)
  return (craters: Crater[]) => {
    if (old.length !== craters.length || craters.some((c, i) => old[i].until !== c.until)) {
      rebuild(craters)
      old = craters
    }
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
      if ((n + 2) % 96 === 0 || n + 2 >= len) {
        side.mesh(scene, false)
        side = new Model()
      }
    }
  }
}
function rail(scene: T.Scene) {
  const track = new Model()
  track.box('#634536', 0, 0.055, 0, 3.68, 0.14, 0.26)
  for (const side of [-1, 1]) {
    track.box('#464652', side * 1.21, 0.15, 0, 0.17, 0.18, 1.07)
    track.box('#b2b8be', side * 1.21, 0.25, 0, 0.16, 0.05, 1.07)
  }
  const poses = []
  for (let i = 0; i < loop; i++) {
    const p = railAt(i)
    poses.push({ ...p, y: ground(p.x, p.z, [], true), rot: -p.yaw })
  }
  for (let i = 0; i < poses.length; i += 60) instances(scene, track, poses.slice(i, i + 60), false)
}
function scenery(scene: T.Scene) {
  const rng = random(195)
  const islands = new Model()
  // Distant islands and trading port outside the playable shoreline.
  for (let i = 0; i < 105; i++) {
    const a = i * 0.36,
      r = 390 + rng() * 110,
      h = 28 + rng() * 114
    const x = Math.sin(a) * r - 65,
      z = Math.cos(a) * r
    islands.cyl(i % 2 ? '#559189' : '#669998', x, h * 0.4 - 13, z, 85, h, 0, 0, 7, 0.21)
  }
  islands.mesh(scene, false)
  const city = new Model()
  for (let i = 0; i < 58; i++) {
    const x = rng() * 280 - 247,
      z = -258 - rng() * 70,
      w = 11 + rng() * 19,
      h = rng() * 75 + 25
    const glass = ['#3b8b9f', '#49778c', '#59acc4', '#5e8799'][i % 4]
    city.box(glass, x, h / 2, z, w, h, w)
    for (let y = 2; y < h; y += 3.8) city.box('#9fced6', x, y, z, w + 0.4, 0.6, w + 0.4)
    city.box('#dfe8ed', x, h, z, w + 1, 1.6, w + 1)
    city.box('#7893a4', x, h + 2, z, w * 0.55, 4, w * 0.55)
    for (const k of [-1, 1]) city.box('#d0ddd9', x + (k * w) / 2, h / 2, z, 0.9, h, w + 0.77)
  }
  city.mesh(scene, false)
  const beach = new Model()
  for (let z = -117; z < 125; z += 12) {
    const x = 39 + rng() * 3,
      c = ['#ff6145', '#ffd02f', '#25adba'][Math.floor(rng() * 3)]
    beach.cyl('#eedfbd', x, 1, z, 0.06, 3)
    beach.cyl(c, x, 2.28, z, 2.1, 0.78, 0, 0, 10, 0.075)
    beach.cyl('#fff1dc', x, 2.48, z, 1.18, 0.4, 0, 0, 10, 0.1)
    for (const k of [-1, 1]) beach.box('#fff4db', x, -0.08, z + k * 1.2, 2.5, 0.17, 0.8, 0, 0.24)
  }
  beach.mesh(scene)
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
  const bushes = []
  for (let i = 0; i < 98; i++) {
    const z = rng() * 210 - 100,
      x = 14 + rng() * 8
    if (!avenues.some((a) => Math.abs(a - z) < 12) && Math.abs(z + 46) > 5)
      bushes.push({ x, z, y: 0, scale: 0.5 + rng() * 0.65 })
  }
  instances(scene, b, bushes)
  const pine = new Model()
  pine.cyl('#815841', 0, 2, 0, 0.39, 4)
  pine.cyl('#358766', 0, 4, 0, 2.9, 5.3, 0, 0, 7, 0.14)
  pine.cyl('#52a354', 0, 6, 0, 2.23, 5.4, 0, 0, 7, 0)
  const forest = []
  for (let j = 0; j < 300; j++) {
    const x = rng() * 210 - 188,
      z = -104 - rng() * 104
    if (streets.some((a) => Math.abs(x - a) < 10)) continue
    forest.push({ x, y: ground(x, z) - 0.39, z, scale: 0.52 + rng() * 1.3 })
  }
  instances(scene, pine, forest, false)
  const clouds = new Model()
  for (let i = 0; i < 30; i++) {
    const x = Math.sin(i * 2.36) * 340,
      z = Math.cos(i * 2.36) * 340,
      y = 62 + rng() * 86
    for (let j = 0; j < 5; j++)
      clouds.cyl(
        '#fffafa',
        x + rng() * 56,
        y + rng() * 7,
        z + rng() * 27,
        11 + rng() * 21,
        3 + rng() * 12,
        0,
        0,
        7,
        0.49,
      )
  }
  const cloudMesh: T.Mesh = clouds.mesh(scene, false)
  cloudMesh.material = new T.MeshBasicMaterial({ color: '#fffdf6', fog: false })
}
