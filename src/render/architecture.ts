import { districtStyle } from './districts.ts'
import * as T from 'three'
import { panelPose } from '../shared/fall.ts'
import { ladderTop } from '../shared/structures.ts'
import {
  ground,
  installedParts,
  arcDepth,
  arcWidth,
  parts,
  buildings,
  storey,
  steps,
  ladderPanels,
  ladders,
  roofHatches,
  terrainBottom,
  type Part,
} from '../shared/map.ts'
import type { SceneState } from '../shared/state.ts'
import { random, type Point } from '../shared/math.ts'
import { Model, instances, sign } from './shapes.ts'
const pi = Math.PI
function facade(b: { x: number; z: number; style: number }) {
  const theme = districtStyle(b)
  const wall = theme.walls[b.style % theme.walls.length]
  const trim =
    theme.name === 'Ocean Drive'
      ? ['#ff604c', '#fcede1', '#217585', '#f37954', '#44989c', '#f7ebc7'][b.style]
      : theme.trim
  return { ...theme, wall, trim }
}
const concrete = '#ddc6a2'

// A quarter of a slab or a half-corner wall, in the same local frame as
// the straight panels. Keep each section attached to its destructible part.
function curvedPanel(p: Part, distant: boolean) {
  const m = new Model()
  const slab = p.kind !== 'wall'
  const sign = p.curve!
  const steps = slab ? 8 : 4
  const point = (i: number, r: number, y: number): [number, number, number] => {
    const a = (i * pi) / 16
    return [
      sign * (r * Math.sin(a) - (slab ? 2 : arcWidth / 2)),
      y,
      r * Math.cos(a) - (slab ? 2 : 4 - arcDepth / 2),
    ]
  }
  const band = (color: string, r: number, lo: number, hi: number) => {
    for (let i = 0; i < steps; i++)
      m.face(color, point(i, r, lo), point(i + 1, r, lo), point(i + 1, r, hi), point(i, r, hi))
  }
  const { wall, trim, glass, shine, roof } = facade(buildings[p.building])
  const color = slab ? (p.kind === 'roof' ? roof : concrete) : wall
  const inner = slab ? 0 : 3.56
  const h = p.h / 2
  band(color, 4, -h, h)
  if (!slab) {
    band('#fff2d4', inner, -h, h)
    band(glass, 4.025, -1.08, 1.08)
    band(shine, 4.04, -0.26, 1.04)
    band(trim, 4.08, 1.35, 1.7)
    if (!distant) {
      band('#fbf2d9', 4.12, -1.17, -1.06)
      for (const i of [0, 2]) {
        const [x, , z] = point(i, 4.07, 0)
        m.box('#fff1c8', x, 0, z, 0.08, 2.24, 0.08)
      }
    }
  }
  for (const y of [-h, h])
    for (let i = 0; i < steps; i++) {
      const top = p.kind === 'floor' && y > 0 ? '#efe1c7' : color
      if (slab) m.face(top, point(i, 0, y), point(i, 4, y), point(i + 1, 4, y))
      else m.face(top, point(i, inner, y), point(i, 4, y), point(i + 1, 4, y), point(i + 1, inner, y))
    }
  for (const i of [0, steps])
    m.face(color, point(i, 4, -h), point(i, 4, h), point(i, inner, h), point(i, inner, -h))
  return m
}

function roundedSkyline(b: (typeof buildings)[number]) {
  const m = new Model()
  const { wall, glass, roof } = facade(b)
  const h = b.floors * storey
  const rim: [number, number][] = []
  for (let k = 0; k < 4; k++)
    for (let i = 0; i <= 4; i++) {
      const a = (k * pi) / 2 + (i * pi) / 8
      rim.push([
        (k < 2 ? 1 : -1) * (b.w / 2 - 4) + 4 * Math.sin(a),
        (k === 0 || k === 3 ? 1 : -1) * (b.d / 2 - 4) + 4 * Math.cos(a),
      ])
    }
  for (const [j, [x, z]] of rim.entries()) {
    const [u, v] = rim[(j + 1) % rim.length]
    const band = (c: string, a: number, d: number) => m.face(c, [x, a, z], [u, a, v], [u, d, v], [x, d, z])
    band(concrete, b.bottom, 0)
    for (let i = 0; i < b.floors; i++) {
      const y = i * storey
      band(wall, y, y + 0.74)
      band(glass, y + 0.74, y + 2.88)
      band(wall, y + 2.88, y + storey)
    }
    band(roof, h, h + 0.34)
    m.face(roof, [0, h + 0.34, 0], [x, h + 0.34, z], [u, h + 0.34, v])
  }
  return m
}

// One mesh for a distant, intact building. It is replaced immediately when
// damaged, keeping gaps and collapsing floors visible from across town.
function skyline(id: number) {
  const b = buildings[id],
    m = new Model()
  if (b.radius) return roundedSkyline(b)
  const { wall, glass, roof } = facade(b)
  const h = b.floors * storey
  const depth = b.base - b.bottom
  m.box(concrete, 0, -depth / 2, 0, b.w, depth, b.d)
  m.box(wall, 0, h / 2, 0, b.w, h, b.d)
  m.box(roof, 0, h + 0.17, 0, b.w + 0.12, 0.34, b.d + 0.12)
  for (let i = 0; i < b.floors; i++) {
    const y = (i + 0.5) * storey
    for (const side of [-1, 1]) {
      const z = (b.d / 2 + 0.07) * side,
        x = (b.w / 2 + 0.07) * side
      m.face(
        glass,
        [-b.w / 2 + 0.4, y - 1, z],
        [b.w / 2 - 0.4, y - 1, z],
        [b.w / 2 - 0.4, y + 0.85, z],
        [-b.w / 2 + 0.4, y + 0.85, z],
      )
      m.face(
        glass,
        [x, y - 1, -b.d / 2 + 0.45],
        [x, y - 1, b.d / 2 - 0.45],
        [x, y + 0.85, b.d / 2 - 0.45],
        [x, y + 0.85, -b.d / 2 + 0.45],
      )
    }
  }
  return m
}

function exteriorLadder(height: number) {
  const m = new Model()
  for (const k of [-1, 1]) {
    m.box('#ffad26', 0, (height + 0.8) / 2, k * 0.47, 0.11, height + 0.8, 0.11)
    for (let y = 0.4; y < height; y += 1.8) m.box('#374257', -0.18, y, k * 0.47, 0.38, 0.13, 0.12)
    m.box('#ffc847', -0.34, height + 0.82, k * 0.47, 0.79, 0.12, 0.12)
    m.box('#ffad26', -0.68, height + 0.43, k * 0.47, 0.12, 0.82, 0.12)
  }
  for (let y = 0.28; y < height; y += 0.34) m.box('#fff1b7', 0, y, 0, 0.095, 0.075, 0.95)
  return m
}

// Panels are batched by material and design. Individual matrices can be
// hidden and restored without rebuilding a whole city after an explosion.
export function architecture(scene: T.Scene, low: boolean) {
  const templates = new Map<string, Part[]>(),
    entries: { m: T.InstancedMesh; i: number; pose: T.Matrix4 }[] = []
  const extras = new Map<number, T.Object3D>()
  // Share an extra run of rungs down to the terrain depth limit.
  const extension = new Model()
  for (const k of [-1, 1])
    extension.box('#ffad26', 0, terrainBottom / 2, k * 0.47, 0.11, -terrainBottom, 0.11)
  for (let y = -0.06; y > terrainBottom; y -= 0.34) extension.box('#fff1b7', 0, y, 0, 0.095, 0.075, 0.95)
  const lower = extension.geometry()
  const blocks = buildings.map((b, id) => {
    const building = new T.Group()
    scene.add(building)
    const far = skyline(id).mesh(scene, false)
    far.position.set(b.x, b.base, b.z)
    const l = ladders[id]
    const ladder = exteriorLadder(l.top - b.base).mesh(building, false)
    ladder.position.set(l.x - 0.31, b.base, l.z)
    const rungs = new T.Mesh(lower, ladder.material)
    rungs.receiveShadow = true
    ladder.add(rungs)
    const hatch = roofHatches[id]
    const lid = new Model()
    lid.box('#c4b9b0', hatch.x, hatch.y, hatch.z, hatch.w, hatch.h, hatch.d)
    const cover = lid.mesh(building, false)
    return { building, far, ladder, rungs, cover }
  })
  const details: { mesh: T.InstancedMesh; full: T.BufferGeometry; simple: T.BufferGeometry }[] = []
  for (const p of installedParts) {
    const area =
      p.building >= 0 ? p.building : districtStyle(p).name + Math.floor(p.x / 40) + ',' + Math.floor(p.z / 45)
    const key =
      area +
      '/' +
      p.kind +
      p.style +
      '/' +
      (p.curve ?? 0) +
      (p.level ? 'u' : 'g') +
      (ladderPanels.has(p.id) ? 'ladder' : '')
    if (!templates.has(key)) templates.set(key, [])
    templates.get(key)!.push(p)
  }
  for (const group of templates.values()) {
    const part = group[0]
    const model = partModel(part)
    const m = instances(
      blocks[part.building]?.building ?? scene,
      model,
      group.map((p) => ({ ...p, rot: (p.side * pi) / 2, scale: p.kind === 'pine' ? p.h / part.h : 1 })),
      part.kind !== 'pine',
    )
    group.forEach((p, i) => {
      const pose = new T.Matrix4()
      m.getMatrixAt(i, pose)
      if (p.kind === 'floor' || p.kind === 'roof' || p.kind === 'stairs') {
        pose.scale(new T.Vector3(p.w / part.w, p.h / part.h, p.d / part.d))
        m.setMatrixAt(i, pose)
      }
      entries[p.id] = { m, i, pose }
    })
    // Cache intact bounds before the first snapshot can hide every instance.
    // Otherwise a building destroyed on join can stay culled after repair.
    m.computeBoundingSphere()
    if (part.kind === 'wall' || part.kind === 'palm' || part.kind === 'roof')
      details.push({ mesh: m, full: m.geometry, simple: partModel(part, true).geometry() })
  }
  const motel = new T.Group()
  motel.position.set(0, buildings[0].base, -3.6)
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
  const old = new Set<number>()
  const fallingPose = new T.Matrix4()
  const axis = new T.Vector3()
  const rotation = new T.Quaternion()
  const moving = new Set<T.InstancedMesh>()
  const damaged = new Set<number>()
  const dropping = new Set<number>()
  return (state: SceneState, player: Point) => {
    const { removed, falling, rising, covers } = state
    let changed = false
    damaged.clear()
    const hidden = (id: number) => removed.has(id) && !rising?.has(parts[id].building)
    for (const id of removed.keys()) if (hidden(id)) damaged.add(parts[id].building)
    blocks.forEach(({ building, far, ladder, rungs, cover }, i) => {
      const b = buildings[i]
      const distanceSq = (player.x - b.x) ** 2 + (player.z - b.z) ** 2
      const detailed = distanceSq < (low ? 74 : 110) ** 2 || damaged.has(i)
      building.visible = detailed
      far.visible = !detailed
      ladder.visible = ladderTop(state, i) !== undefined
      const box = rising?.get(i)
      const closed = !!box || !!covers?.includes(i)
      if (cover.visible !== closed) changed = true
      cover.visible = closed
      const offset = box ? box.y + box.h / 2 - ladders[i].top : 0
      const l = ladders[i]
      rungs.visible = detailed && ladder.visible && ground(l.x, l.z, state.earth) < b.base + offset
      if (building.position.y !== offset) {
        changed = true
        building.position.y = offset
        far.position.y = b.base + offset
        if (i === 0) motel.position.y = b.base + offset
      }
    })
    for (const { mesh, full, simple } of details) {
      const { center, radius } = mesh.boundingSphere!
      const dx = center.x - player.x,
        dz = center.z - player.z
      const range = radius + (low ? 18 : 40) + (mesh.geometry === full ? 5 : 0)
      mesh.geometry = dx * dx + dz * dz < range * range ? full : simple
    }
    const set = (id: number, visible: boolean) => {
      changed = true
      const { m, i, pose } = entries[id]
      m.setMatrixAt(i, visible ? pose : zero)
      m.instanceMatrix.needsUpdate = true
      const sign = extras.get(id)
      if (sign) sign.visible = visible
    }
    for (const id of old)
      if (!hidden(id)) {
        set(id, true)
        old.delete(id)
      }
    for (const id of removed.keys())
      if (!old.has(id) && hidden(id)) {
        set(id, false)
        old.add(id)
      }
    for (const id of dropping)
      if (!falling?.has(id)) {
        set(id, !hidden(id))
        dropping.delete(id)
      }
    // A toppling tower leaves the original instance bounds.
    for (const m of moving) m.frustumCulled = true
    moving.clear()
    if (falling)
      for (const [id, drop] of falling) {
        const { m, i, pose } = entries[id]
        const tip = state.toppling?.get(id)
        const panel = panelPose(parts[id], drop, tip)
        if (tip) {
          if (tip.motion) fallingPose.makeRotationFromQuaternion(rotation.copy(tip.motion.rotation))
          else fallingPose.makeRotationAxis(axis.set(tip.z, 0, -tip.x), panel.angle)
          m.frustumCulled = false
          moving.add(m)
        } else fallingPose.makeRotationZ(panel.angle)
        fallingPose.multiply(pose).setPosition(panel.x, panel.y, panel.z)
        m.setMatrixAt(i, fallingPose)
        m.instanceMatrix.needsUpdate = true
        dropping.add(id)
        changed = true
      }
    return changed
  }
}
export function partModel(p: Part, distant = false) {
  if (p.curve) return curvedPanel(p, distant)
  const m = new Model()
  const s = p.style
  if (p.kind === 'floor') {
    const top = p.h / 2 + 0.002
    m.box(concrete, 0, 0, 0, p.w, p.h, p.d)
    m.face(
      '#efe1c7',
      [-p.w / 2 + 0.02, top, -p.d / 2 + 0.02],
      [-p.w / 2 + 0.02, top, p.d / 2 - 0.02],
      [p.w / 2 - 0.02, top, p.d / 2 - 0.02],
      [p.w / 2 - 0.02, top, -p.d / 2 + 0.02],
    )
  }
  if (p.kind === 'entry') {
    m.box(facade(buildings[p.building]).wall, 0, 0, 0, 4, p.h, 0.44)
    m.box('#184554', 0, -0.08, 0.28, 4, 0.49, 0.2)
    m.box('#f5c13b', 0, -0.35, 0.26, 4, 0.09, 0.25)
    for (const k of [-1, 1]) {
      m.box('#fff7cc', k * 0.15, -0.08, 0.39, 0.42, 0.08, 0.04, 0, 0, k * 0.55)
      m.box('#ffd14a', k * 1.77, -0.08, 0.39, 0.14, 0.25, 0.05)
    }
  }
  if (p.kind === 'stairs') {
    const w = p.w / steps,
      h = p.h / steps
    for (let i = 0; i < steps; i++) {
      const x = -p.w / 2 + (i + 0.5) * w,
        y = -p.h / 2 + (i + 0.5) * h
      m.box('#3b5162', x, y, 0, w, h, p.d)
      m.box('#ffc44e', x - w / 2 + 0.04, y + h / 2, 0, 0.08, 0.025, p.d)
    }
    for (const k of [-1, 1])
      m.box(
        '#203e54',
        0,
        -0.18,
        k * (p.d / 2 - 0.17),
        Math.hypot(p.w, p.h),
        0.2,
        0.11,
        0,
        0,
        Math.atan2(p.h, p.w),
      )
    const side = buildings[p.building].z > 90 ? 1 : -1
    const z = side * (p.d / 2 - 0.08)
    for (let i = 0; i <= steps; i += 3)
      m.box('#215261', -p.w / 2 + i * w, -p.h / 2 + i * h + 0.48, z, 0.065, 0.96, 0.065)
    m.box('#ffab35', 0, 0.96, z, Math.hypot(p.w, p.h), 0.09, 0.1, 0, 0, Math.atan2(p.h, p.w))
  }
  if (p.kind === 'roof') {
    const theme = districtStyle(buildings[p.building])
    m.box(theme.roof, 0, 0, 0, p.w, 0.34, p.d)
    if (!distant) {
      m.box(theme.name === 'Ocean Drive' ? '#c4b9b0' : theme.roof, 0, 0.176, 0, p.w - 0.04, 0.02, p.d - 0.04)
      if (theme.name === 'Garden Market')
        for (let i = -4; i <= 4; i++) m.box('#eb8953', i * 0.44, 0.194, 0, 0.06, 0.036, p.d - 0.04)
    }
  }
  if (p.kind === 'wall') {
    const { name, trim, wall, glass, shine } = facade(buildings[p.building])
    m.box(wall, 0, 0, 0, 4, 3.6, 0.44)
    if (!distant) {
      const panel = (color: string, half: number, bottom: number, top: number, z: number) =>
        m.face(color, [half, bottom, z], [-half, bottom, z], [-half, top, z], [half, top, z])
      panel('#315268', 2, -1.79, -0.97, -0.225)
      panel(trim, 2, -0.99, -0.91, -0.23)
      panel('#fff4df', 1.56, -0.74, 1.12, -0.225)
      panel('#8cc0c4', 1.48, -0.66, 1.04, -0.23)
      panel('#fffae8', 0.04, -0.71, 1.09, -0.235)
      m.box('#fff4df', 0, -0.74, -0.29, 3.24, 0.09, 0.16)
    }
    if (ladderPanels.has(p.id)) {
      m.box(trim, 0, 1.52, 0.24, 4, 0.23, 0.06)
      return m
    }
    if (name === 'Glass Quay') {
      // Floor-to-ceiling glazing with a continuous silver mullion.
      m.box(glass, 0, 0, 0.24, 4, 3.44, 0.05)
      m.face(shine, [-2, -0.3, 0.27], [2, -0.75, 0.27], [2, 1.67, 0.27], [-2, 1.67, 0.27])
      m.box('#def6ff', -1.88, 0, 0.34, 0.18, 3.6, 0.26)
      if (!distant) {
        m.box('#a9ddf2', 0, 0, 0.31, 0.055, 3.48, 0.1)
        m.box(trim, 0, 1.68, 0.31, 4, 0.062, 0.07)
        m.box('#2a516d', 0, -1.68, 0.31, 4, 0.15, 0.11)
      }
      return m
    }
    if (name === 'Foundry') {
      // Recessed factory windows, iron columns and an amber lintel.
      m.box(glass, 0, 0.04, 0.24, 2.95, 2.38, 0.08)
      m.face(shine, [-1.36, 0, 0.29], [1.36, 0, 0.29], [1.36, 1.14, 0.29], [-1.36, 1.14, 0.29])
      m.box('#383e47', 0, -1.54, 0.29, 4, 0.32, 0.24)
      m.box(trim, 0, 1.28, 0.3, 3.18, 0.12, 0.25)
      if (!distant) {
        m.box('#414552', -1.9, 0, 0.32, 0.19, 3.6, 0.29)
        for (let i = -1; i <= 1; i++) {
          m.box('#172938', i * 0.7, 0, 0.32, 0.075, 2.32, 0.065)
          m.box('#172938', 0, 0.04 + i * 0.58, 0.32, 2.94, 0.07, 0.065)
        }
      }
      return m
    }
    if (distant) {
      // At street-block distances use flat windows and trim in place of individual rails and awnings.
      const panel = (color: string, x: number, bottom: number, top: number, z: number) =>
        m.face(color, [-x, bottom, z], [x, bottom, z], [x, top, z], [-x, top, z])
      panel(trim, 2, 1.38, 1.72, 0.35)
      panel('#fff4e1', 2, 1.72, 1.81, 0.49)
      panel(p.level ? glass : '#215060', 1.55, p.level ? -0.9 : -1.6, 1.04, 0.31)
      panel(shine, 1.5, -0.28, 0.96, 0.35)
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
      if (name === 'Garden Market' || s === 0 || s === 3) {
        for (let i = 0; i < 8; i++)
          m.box(i % 2 ? trim : '#fff1d7', -1.75 + i * 0.5, 1.12, 0.84, 0.501, 0.14, 1.42, 0.24)
        m.box(trim, 0, 0.91, 1.51, 4, 0.24, 0.09)
      }
    } else {
      m.box('#fff6db', 0, 0.08, 0.235, 3.25, 2.1, 0.1)
      m.box(glass, 0, 0.08, 0.295, 3.04, 1.92, 0.05)
      m.box(shine, 0, 0.34, 0.327, 2.98, 1.23, 0.02)
      m.box('#fbe7c4', 0, 0.08, 0.35, 0.08, 2, 0.09)
      m.box('#fff9e6', 0, -0.99, 0.38, 3.33, 0.11, 0.43)
      if (name === 'Garden Market') {
        for (const k of [-1, 1]) {
          m.box(trim, k * 1.56, 0.06, 0.42, 0.59, 2.18, 0.16)
          m.box('#a94a2b', k * 0.8, -0.94, 0.54, 1.3, 0.35, 0.44)
          for (const u of [-0.4, 0, 0.4])
            m.cyl(u ? '#439555' : '#f56488', k * 0.8 + u, -0.71, 0.56, 0.23, 0.31, 0, 0, 6, 0.69)
        }
      } else if (s === 0 || s === 2 || s === 5) {
        m.box('#faf4e6', 0, -1.56, 0.72, 4, 0.22, 1.3)
        m.box(trim, 0, -0.65, 1.29, 4, 0.09, 0.09)
        for (let i = -4; i <= 4; i++) m.box('#fff0d4', i * 0.46, -1.06, 1.29, 0.044, 0.84, 0.045)
      }
    }
  }
  if (p.kind === 'palm') {
    const area = districtStyle(p).name
    if (area === 'Ocean Drive') palm(m, s, distant)
    else {
      // Keep the same destructible trunk and vary the canopy by neighborhood.
      m.cyl('#765440', 0, -0.5, 0, 0.31, 5.8, 0, 0, 7, 0.68)
      if (area === 'Glass Quay') {
        m.cyl('#176963', 0, 2.3, 0, 1.4, 5.2, 0, 0, 8, 0.24)
        m.cyl('#41a076', 0, 4.5, 0, 0.91, 2.85, 0, 0, 8, 0.04)
      } else {
        const colors =
          area === 'Foundry' ? ['#b9492c', '#ec842f', '#ffb442'] : ['#318552', '#79be4c', '#bdd94b']
        for (let i = 0; i < (distant ? 2 : 4); i++)
          m.cyl(
            colors[i % 3],
            Math.sin(i * 3) * 0.8,
            1.2 + i * 0.72,
            Math.cos(i * 3) * 0.6,
            2.54 - i * 0.3,
            2.4,
            0,
            0,
            7,
            0.62,
          )
      }
    }
  }
  if (p.kind === 'pine') {
    const scale = p.h / 4
    m.cyl('#815841', 0, 0, 0, 0.39 * scale, p.h)
    m.cyl('#358766', 0, 2 * scale, 0, 2.9 * scale, 5.3 * scale, 0, 0, 7, 0.14)
    m.cyl('#52a354', 0, 4 * scale, 0, 2.23 * scale, 5.4 * scale, 0, 0, 7, 0)
  }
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
