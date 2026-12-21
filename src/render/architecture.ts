import * as T from 'three'
import { parts, type Part } from '../shared/map.ts'
import { random, type Point } from '../shared/math.ts'
import { Model, instances, sign } from './shapes.ts'
const pi = Math.PI
const wallColors = ['#ffe6c6', '#f49776', '#75c8b8', '#fada75', '#eeeeeb', '#dc9e8f']
const accents = ['#ff604c', '#fcede1', '#217585', '#f37954', '#44989c', '#f7ebc7']

// Panels are batched by material and design. Individual matrices can be
// hidden and restored without rebuilding a whole city after an explosion.
export function architecture(scene: T.Scene, low: boolean) {
  const templates = new Map<string, Part[]>(),
    entries: { m: T.InstancedMesh; i: number; pose: T.Matrix4 }[] = []
  const extras = new Map<number, T.Object3D>()
  const details: { mesh: T.InstancedMesh; full: T.BufferGeometry; simple: T.BufferGeometry }[] = []
  for (const p of parts) {
    const area = p.building >= 0 ? p.building : Math.floor(p.x / 40) + ',' + Math.floor(p.z / 45)
    const key = area + '/' + p.kind + p.style + (p.level ? 'u' : 'g')
    if (!templates.has(key)) templates.set(key, [])
    templates.get(key)!.push(p)
  }
  for (const group of templates.values()) {
    const part = group[0]
    const model = partModel(part)
    const m = instances(
      scene,
      model,
      group.map((p) => ({ ...p, rot: (p.side * pi) / 2 })),
    )
    if (part.kind === 'wall' || part.kind === 'palm' || part.kind === 'roof') {
      // Use full bounds for both levels. Only geometry changes, so the same
      // per-panel transforms still hide destroyed parts at either distance.
      m.computeBoundingSphere()
      details.push({ mesh: m, full: m.geometry, simple: partModel(part, true).geometry() })
    }
    group.forEach((p, i) => {
      const pose = new T.Matrix4()
      m.getMatrixAt(i, pose)
      entries[p.id] = { m, i, pose }
    })
  }
  const motel = new T.Group()
  motel.position.set(0, 0, -3.6)
  scene.add(motel)
  const m = new Model()
  m.box('#a63333', -11.96, 8.7, -7.1, 2.08, 9.7, 0.5)
  m.box('#ff614a', -11.96, 8.7, -7.1, 2.14, 9.55, 0.55)
  for (const x of [-12.94, -10.98]) m.box('#fff7c2', x, 8.7, -6.805, 0.055, 9.55, 0.06)
  for (let i = 0; i < 3; i++) m.box('#ffe2a2', -11.96, 4.06 - i * 0.23, -7.1, 2.25, 0.095, 0.66)
  m.mesh(motel)
  sign(motel, 'MOTEL', '#e94836', '#fff2ce', -11.96, 8.7, -6.81, 1.82, 9, 0, true)
  extras.set(parts.find((p) => p.building === 0 && p.side === 1 && p.level === 2 && p.z === -9)!.id, motel)
  const zero = new T.Matrix4().makeScale(0, 0, 0)
  let old = new Set<number>()
  return (removed: Map<number, number>, player: Point) => {
    for (const { mesh, full, simple } of details) {
      const { center, radius } = mesh.boundingSphere!
      const dx = center.x - player.x,
        dz = center.z - player.z
      const range = radius + (low ? 40 : 65) + (mesh.geometry === full ? 5 : 0)
      mesh.geometry = dx * dx + dz * dz < range * range ? full : simple
    }
    let changed = false
    const set = (id: number, visible: boolean) => {
      changed = true
      const { m, i, pose } = entries[id]
      m.setMatrixAt(i, visible ? pose : zero)
      m.instanceMatrix.needsUpdate = true
      const sign = extras.get(id)
      if (sign) sign.visible = visible
    }
    for (const id of old) if (!removed.has(id)) set(id, true)
    for (const id of removed.keys()) if (!old.has(id)) set(id, false)
    if (changed) old = new Set(removed.keys())
    return changed
  }
}
export function partModel(p: Part, distant = false) {
  const m = new Model()
  const s = p.style
  if (p.kind === 'roof') {
    m.box('#e6d8c8', 0, 0, 0, 4, 0.34, 4)
    if (!distant) m.box('#c4b9b0', 0, 0.176, 0, 3.96, 0.02, 3.96)
  }
  if (p.kind === 'wall') {
    const trim = accents[s],
      glass = ['#277083', '#254d63', '#226778', '#345679', '#306785', '#29425f'][s]
    m.box(wallColors[s], 0, 0, 0, 4, 3.6, 0.44)
    if (distant) {
      // At street-block distances use flat windows and trim in place of individual rails and awnings.
      const panel = (color: string, x: number, bottom: number, top: number, z: number) =>
        m.face(color, [-x, bottom, z], [x, bottom, z], [x, top, z], [-x, top, z])
      panel(trim, 2, 1.38, 1.72, 0.35)
      panel('#fff4e1', 2, 1.72, 1.81, 0.49)
      panel(p.level ? glass : '#215060', 1.55, p.level ? -0.9 : -1.6, 1.04, 0.31)
      panel('#4894a5', 1.5, -0.28, 0.96, 0.35)
      panel('#fbe7c4', 0.05, -0.9, 1.04, 0.4)
      return m
    }
    m.box(trim, 0, 1.55, 0.26, 4, 0.34, 0.19)
    m.box('#fff4e1', 0, 1.76, 0.31, 4, 0.09, 0.38)
    if (p.level === 0) {
      m.box('#215060', 0, -0.28, 0.232, 3.46, 2.77, 0.09)
      m.box('#327483', 0, 0.15, 0.29, 3.34, 1.64, 0.03)
      m.box('#fffcdf', 0, -0.28, 0.31, 0.07, 2.75, 0.07)
      m.box('#dbd4bc', 0, -1.64, 0.34, 4, 0.32, 0.18)
      if (s === 0 || s === 3) {
        for (let i = 0; i < 8; i++)
          m.box(i % 2 ? '#ff6044' : '#fff1d7', -1.75 + i * 0.5, 1.12, 0.84, 0.501, 0.14, 1.42, 0.24)
        m.box(trim, 0, 0.91, 1.51, 4, 0.24, 0.09)
      }
    } else {
      m.box('#fff6db', 0, 0.08, 0.235, 3.25, 2.1, 0.1)
      m.box(glass, 0, 0.08, 0.295, 3.04, 1.92, 0.05)
      m.box('#4894a5', 0, 0.34, 0.327, 2.98, 1.23, 0.02)
      m.box('#fbe7c4', 0, 0.08, 0.35, 0.08, 2, 0.09)
      m.box('#fff9e6', 0, -0.99, 0.38, 3.33, 0.11, 0.43)
      if (s === 0 || s === 2 || s === 5) {
        m.box('#faf4e6', 0, -1.56, 0.72, 4, 0.22, 1.3)
        m.box(trim, 0, -0.65, 1.29, 4, 0.09, 0.09)
        for (let i = -4; i <= 4; i++) m.box('#fff0d4', i * 0.46, -1.06, 1.29, 0.044, 0.84, 0.045)
      }
    }
  }
  if (p.kind === 'palm') palm(m, s, distant)
  if (p.kind === 'signal' || p.kind === 'light') {
    const signal = p.kind === 'signal',
      grey = '#344552'
    m.cyl(grey, 0, 0, 0, 0.11, p.h, 0, 0, 8, 0.76)
    m.cyl('#253340', 0, -p.h / 2 + 0.45, 0, 0.19, 0.9)
    m.cyl('#f6b340', 0, -p.h / 2 + 0.87, 0, 0.194, 0.12)
    if (signal) {
      m.box(grey, 3.5, 2.88, 0, 7, 0.14, 0.14)
      for (const x of [0.22, 3.1, 6.45]) {
        m.box('#fab228', x, 2.13, 0, 0.61, 1.55, 0.37)
        m.box('#243445', x, 2.13, 0.2, 0.5, 1.44, 0.08)
        for (let i = 0; i < 3; i++) {
          m.cyl(['#9d352f', '#65472b', '#26ff9c'][i], x, 2.59 - i * 0.46, 0.26, 0.18, 0.08, pi / 2)
          m.box(grey, x, 2.79 - i * 0.46, 0.37, 0.42, 0.05, 0.27)
        }
      }
    } else {
      m.box(grey, -0.92, 3.46, 0, 2.1, 0.115, 0.11, 0, 0, -0.23)
      m.box('#364757', -2.2, 3.68, 0, 1.22, 0.18, 0.47)
      m.box('#fffbce', -2.27, 3.58, 0, 1, 0.05, 0.37)
    }
  }
  if (p.kind === 'crate') {
    m.box('#a46338', 0, 0, 0, 1.19, 1.19, 1.19)
    for (let i = 0; i < 2; i++)
      for (const side of [-1, 1]) {
        m.box('#dda45c', 0, side * 0.48, 0, 1.22, 0.14, 1.23)
        m.box('#d3904c', 0, 0, side * 0.602, 1.41, 0.12, 0.022, 0, 0, side * 0.75)
        m.box('#dda45c', side * 0.51, 0, i ? -0.6 : 0.6, 0.14, 1.14, 0.04)
      }
  }
  return m
}
function palm(m: Model, style: number, distant: boolean) {
  const rng = random(363 + style),
    h = 6 + style * 0.72
  if (distant) m.cyl('#8c5d41', 0.25, h / 2 - 3.4, 0, 0.3, h, 0, -0.5 / h, 5, 0.6)
  else
    for (let i = 0; i < 9; i++) {
      m.cyl(
        i % 2 ? '#a37550' : '#8c5d41',
        0.53 * (i / 9) ** 2,
        ((i + 0.5) * h) / 9 - 3.4,
        0,
        0.32 - i * 0.016,
        h / 9 + 0.03,
        0,
        -i * 0.017,
        8,
        0.87,
      )
    }
  const colors = ['#258656', '#67b942', '#429438', '#93c941', '#327f37', '#4ca034']
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4 + style,
      len = i < 10 ? 3.25 + rng() * 1.58 : 2 + rng(),
      up = i < 10 ? 1.15 + rng() * 0.52 : 2.05 + rng() * 0.85
    function at(t: number, w = 0, fold = 0): [number, number, number] {
      return [
        0.51 + Math.sin(a) * t * len + Math.cos(a) * w,
        h - 3.43 + up * Math.sin(t * 2.24) - len * 0.52 * t * t + fold,
        Math.cos(a) * t * len - Math.sin(a) * w,
      ]
    }
    for (const side of [-1, 1]) {
      const c = colors[(i + (side === 1 ? 2 : 0)) % 6]
      const segments = distant ? 2 : 6
      for (let j = 0; j < segments; j++) {
        const a = j / segments,
          b = (j + 1) / segments
        const w = (t: number) => Math.sin(t * Math.PI) ** 0.65 * side * 0.52
        m.face(c, at(a), at(b), at(b + 0.024, w(b) * 0.77, -0.17), at(a + 0.046, w(a), -0.15))
      }
    }
  }
  if (!distant)
    for (const x of [0.21, 0.56, 0.8]) m.cyl('#775033', x, h - 3.65, 0.22, 0.19, 0.46, 0, 0.3, 7, 0.68)
}
