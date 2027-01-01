import * as T from 'three'
import { colors, isNetRocket, isSpeedCar, isRocketCar, type Body } from '../shared/state.ts'
import { Model } from './shapes.ts'

const missilePaint = new T.MeshBasicMaterial({ vertexColors: true, fog: false })
const dark = '#141b26',
  black = '#111620',
  steel = '#96a4ae',
  glass = '#213649'
export function car(parent: T.Group, b: Body) {
  const m = new Model(),
    paint = b.hp ? colors[b.style] : '#3d3532',
    red = b.hp ? '#ff302a' : '#301f21'
  const trim = b.hp ? '#e9f2f3' : '#29232a',
    broken = b.hp < 55
  m.box(black, 0, -0.36, 0, 1.92, 0.22, 4.29)
  m.box(paint, 0, -0.055, 0, 1.97, 0.58, 4.29)
  m.box(paint, 0, 0.18, -1.43, 1.96, 0.18, 1.39, 0.064)
  m.box(dark, 0, -0.235, -2.16, 1.89, 0.24, 0.1)
  m.box(dark, 0, 0.065, -2.17, 1, 0.16, 0.1)
  m.box(black, 0, -0.4, -2.16, 2.04, 0.07, 0.26)
  m.box(dark, 0, 0.038, 2.164, 1.92, 0.25, 0.1)
  m.box(black, 0, -0.315, 2.17, 1.96, 0.19, 0.13)
  m.box(steel, 0, -0.155, 2.187, 0.48, 0.18, 0.04)
  m.box('#eedfbc', 0, -0.155, 2.213, 0.4, 0.13, 0.025)
  m.box(paint, 0, 0.22, 1.72, 1.98, 0.15, 0.89)
  m.box(glass, 0, 0.38, 0.18, 1.69, 0.45, 1.52)
  m.box(broken ? black : glass, 0, 0.46, -0.695, 1.7, 0.095, 0.83, -0.577)
  m.box(glass, 0, 0.47, 1.14, 1.68, 0.105, 1, 0.53)
  for (let j = 0; j < 4; j++) m.box('#31455b', 0, 0.65 - j * 0.08, 0.934 + j * 0.132, 1.53, 0.026, 0.029)
  m.box('#304f68', 0, 0.608, -0.6, 1.57, 0.054, 0.24, -0.58)
  m.box(paint, 0, 0.717, 0.21, 1.67, 0.1, 1.26)
  const wheels: T.Group[] = []
  for (const k of [-1, 1]) {
    m.face(glass, [k * 0.841, 0.21, -1.126], [k * 0.841, 0.678, -0.378], [k * 0.841, 0.21, -0.378])
    m.face(glass, [k * 0.841, 0.21, 0.717], [k * 0.841, 0.678, 0.717], [k * 0.841, 0.21, 1.55])
    m.box(paint, k * 0.84, 0.475, -0.69, 0.083, 0.095, 0.89, -0.565)
    m.box(paint, k * 0.84, 0.477, 1.04, 0.132, 0.12, 1, 0.52)
    m.box(black, k * 0.85, 0.47, 0.164, 0.08, 0.53, 0.092)
    m.box(paint, k * 0.936, 0.33, -0.61, 0.29, 0.13, 0.21)
    m.box(black, k * 0.991, -0.29, 0, 0.07, 0.12, 2.2)
    m.box(steel, k * 0.998, 0.087, 0.42, 0.04, 0.058, 0.22)
    m.box(trim, k * 0.725, 0.068, -2.19, 0.46, 0.148, 0.09)
    m.box('#ffa82d', k * 0.953, 0.064, -2.19, 0.063, 0.147, 0.085)
    m.box(red, k * 0.63, 0.05, 2.23, 0.51, 0.128, 0.049)
    m.box('#ff8b78', k * 0.64, 0.067, 2.257, 0.47, 0.023, 0.012)
    for (let j = 0; j < 2; j++) m.box(black, k * (0.55 + j * 0.16), 0.053, 2.268, 0.027, 0.14, 0.01)
    m.cyl(steel, k * 0.77, -0.337, 2.23, 0.088, 0.16, Math.PI / 2)
    m.cyl(black, k * 0.77, -0.337, 2.313, 0.07, 0.025, Math.PI / 2)
    if (b.style % 2 === 0) {
      m.box(dark, k * 0.16, 0.281, -1.42, 0.238, 0.013, 1.42, 0.064)
      m.box(dark, k * 0.16, 0.774, 0.21, 0.238, 0.014, 1.2)
      m.box(dark, k * 0.16, 0.304, 1.72, 0.238, 0.012, 0.86)
      m.box(dark, k * 0.68, 0.38, 1.9, 0.077, 0.24, 0.12)
    }
    for (const dz of [-1, 1]) {
      m.box(paint, k * 0.923, 0.12, dz * 1.37, 0.225, 0.32, 1.09)
      const tire = new Model(),
        mask = (dz < 0 ? 1 : 4) * (k < 0 ? 1 : 2),
        flat = !!(b.tires & mask)
      if (!flat) tire.cyl('#151922', 0, 0, 0, 0.421, 0.31, 0, Math.PI / 2, 16)
      tire.cyl('#323844', 0, 0, 0, 0.283, 0.33, 0, Math.PI / 2, 14)
      tire.cyl(steel, k * 0.168, 0, 0, 0.238, 0.035, 0, Math.PI / 2, 14)
      tire.cyl(dark, k * 0.19, 0, 0, 0.203, 0.013, 0, Math.PI / 2, 14)
      for (let j = 0; j < 5; j++) tire.box(steel, k * 0.202, 0, 0, 0.022, 0.423, 0.043, (j * Math.PI) / 5)
      const group = new T.Group()
      group.position.set(k * 0.9, -0.31, dz * 1.35)
      parent.add(group)
      tire.mesh(group)
      wheels.push(group)
    }
  }
  if (b.style % 2 === 0) m.box(paint, 0, 0.503, 1.91, 2.023, 0.064, 0.31)
  if (isSpeedCar(b)) {
    // Wide carbon wing, vented hood and matching side skirts.
    for (const k of [-1, 1]) {
      m.box(black, k * 0.67, 0.48, 1.88, 0.075, 0.42, 0.16, 0.25)
      m.box(paint, k * 1.06, 0.7, 1.97, 0.052, 0.24, 0.55, -0.15)
      m.box(dark, k * 0.57, 0.29, -1.42, 0.44, 0.04, 0.73, 0.064)
      for (let j = 0; j < 4; j++)
        m.box(steel, k * 0.57, 0.327 - j * 0.011, -1.65 + j * 0.17, 0.41, 0.04, 0.06, -0.25)
      m.box(black, k * 1.01, -0.24, 0, 0.08, 0.18, 1.7)
      m.box(paint, k * 1.04, -0.35, 0, 0.09, 0.05, 1.85)
    }
    m.box(black, 0, 0.72, 1.97, 2.1, 0.09, 0.46, -0.15)
    m.box(black, 0, 0.776, 0.21, 1.45, 0.018, 1.2)
    m.box(black, 0, -0.39, -2.21, 2.2, 0.09, 0.32)
  }
  let plume: T.Group | undefined
  if (isRocketCar(b)) {
    for (const k of [-1, 1]) {
      m.box(paint, k * 0.92, 0.52, 1.66, 0.095, 0.74, 0.48, -0.53)
      m.box(dark, k * 0.92, 0.86, 1.87, 0.11, 0.14, 0.53, -0.53)
      m.box(dark, k * 1.01, -0.08, 0, 0.07, 0.26, 1.52)
      for (let j = -1; j <= 1; j++) m.box(paint, k * 1.055, -0.08, 0.38 + j * 0.19, 0.02, 0.21, 0.08, -0.46)
    }
    const axis = Math.PI / 2
    m.cyl(dark, 0, 0.03, 2.24, 0.48, 0.46, axis, 0, 14, 0.77)
    m.cyl(steel, 0, 0.03, 2.48, 0.36, 0.25, axis, 0, 14, 1.21)
    m.cyl(black, 0, 0.03, 2.61, 0.38, 0.03, axis, 0, 14)
    m.cyl(b.hp ? '#ff5719' : dark, 0, 0.03, 2.64, 0.28, 0.04, axis, 0, 14)
    plume = new T.Group()
    plume.position.set(0, 0.03, 2.66)
    parent.add(plume)
    const jet = new Model()
    jet.cyl('#ff541b', 0, 0, 0.57, 0.34, 1.14, axis, 0, 12, 0.38)
    jet.cyl('#ffae20', 0, 0, 1.18, 0.23, 1.36, axis, 0, 10, 0.17)
    jet.cyl('#fff7aa', 0, 0, 1.7, 0.14, 1.35, axis, 0, 9, 0)
    jet.mesh(plume, false)
  }
  if (broken) {
    m.box('#2e2526', 0.41, 0.26, -1.45, 0.76, 0.06, 1.32, 0.11, 0.2, 0.07)
    m.box(black, 0.47, 0.19, 2.14, 0.71, 0.21, 0.19, 0, 0.1, 0.17)
    m.box(black, -0.971, 0.07, 0.2, 0.13, 0.31, 0.66, 0, 0.17)
    m.box('#524141', -0.37, 0.39, -1.9, 1, 0.12, 0.57, 0.41, 0.15)
  }
  m.mesh(parent)
  let time = 0
  return (dt: number, v: Body) => {
    if (plume) {
      plume.visible = v.boosting && v.hp > 0
      time += dt
      plume.scale.z = 1 + Math.sin(time * 41) * 0.15
    }
    for (const wheel of wheels) wheel.rotation.x -= dt * Math.hypot(v.vx, v.vz) * 2.38
  }
}
export function train(parent: T.Group, b: Body) {
  const m = new Model(),
    engine = b.style === 0,
    c = engine ? '#e93824' : '#f3ead1'
  m.box('#252d39', 0, -1.28, 0, 3.51, 0.66, 11.53)
  m.box(c, 0, 0.315, 0, 3.54, 3.06, 11.73)
  m.box('#ff5032', 0, -0.85, 0, 3.59, 0.65, 11.77)
  m.box(black, 0, -1.19, 0, 3.69, 0.2, 11.9)
  m.box('#536274', 0, 1.88, 0, 3.48, 0.23, 11.64)
  m.box('#adb8bc', 0, 2, 0, 2.45, 0.24, 6.9)
  if (engine) {
    m.box('#273344', 0, 0.92, -5.895, 3.31, 1.32, 0.13)
    m.box('#ffcc36', 0, -0.13, -5.935, 3.59, 0.44, 0.12)
    m.box(c, 0, 0.94, -5.976, 0.13, 1.45, 0.16)
    m.box('#fffde6', 0, 1.702, -5.899, 0.78, 0.32, 0.27)
  }
  for (const k of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      const z = i * 2.06
      m.box(engine && i !== -2 ? '#353b42' : glass, k * 1.795, 0.84, z, 0.076, 1.36, 1.85)
      m.box(engine ? '#ffb32a' : '#fd4d39', k * 1.79, -0.12, z, 0.11, 0.3, 2.1)
      if (engine && i !== -2)
        for (let j = 0; j < 6; j++) m.box('#667182', k * 1.845, 0.37 + j * 0.2, z, 0.051, 0.075, 1.8)
    }
    m.box('#fff4c6', k * 1.22, -0.43, -5.945, 0.52, 0.25, 0.16)
    for (const z of [-4.3, -2.95, 2.95, 4.3])
      m.cyl('#273341', k * 1.37, -1.35, z, 0.55, 0.39, 0, Math.PI / 2, 12)
  }
  m.mesh(parent)
}
export function prop(parent: T.Group, b: Body) {
  const m = new Model()
  if (b.kind === 'pad') {
    m.cyl('#242745', 0, 0, 0, 1.4, 0.42, 0, 0, 18)
    m.cyl('#fd4191', 0, 0.14, 0, 1.43, 0.18, 0, 0, 18)
    m.cyl('#44276c', 0, 0.23, 0, 1.17, 0.04, 0, 0, 18)
    for (let i = -1; i <= 1; i++)
      for (const k of [-1, 1]) m.box('#60fff4', k * 0.27, 0.26, i * 0.4, 0.66, 0.02, 0.13, 0, -k * 0.5)
  } else if (b.kind === 'drone') {
    m.box(black, 0, 0, 0, 1, 0.45, 0.71)
    m.box('#ff2600', 0, 0, -0.37, 0.72, 0.16, 0.1)
    for (const x of [-0.62, 0.62])
      for (const z of [-0.54, 0.54]) {
        m.cyl('#e93427', x, 0.2, z, 0.27, 0.24)
        m.cyl(black, x, 0.35, z, 0.48, 0.05)
      }
  } else if (isNetRocket(b)) {
    m.cyl('#227385', 0, 0, 0, 0.16, 0.88, Math.PI / 2)
    m.cyl('#ffc23d', 0, 0, -0.56, 0.18, 0.26, -Math.PI / 2, 0, 10, 0.25)
    for (const z of [-0.39, -0.23, -0.07]) m.cyl('#53fff2', 0, 0, z, 0.18, 0.06, Math.PI / 2)
    m.box(black, 0, 0, 0.31, 0.61, 0.05, 0.27)
    m.box(black, 0, 0, 0.31, 0.05, 0.61, 0.27)
    m.cyl('#ff7938', 0, 0, 0.49, 0.18, 0.17, Math.PI / 2)
    m.cyl('#ffdf49', 0, 0, 0.82, 0.16, 0.61, Math.PI / 2, 0, 8, 0)
    m.cyl('#fffbd4', 0, 0, 0.68, 0.12, 0.32, Math.PI / 2)
    parent.add(new T.Mesh(m.geometry(), missilePaint))
    return
  } else if (b.kind === 'rocket' && b.style === 1) {
    m.cyl('#49593c', 0, 0, 0, 0.2, 1.12, Math.PI / 2)
    m.cyl('#ff4030', 0, 0, -0.68, 0.21, 0.37, -Math.PI / 2, 0, 10, 0.08)
    m.cyl('#ffbd24', 0, 0, 0.67, 0.16, 0.4, Math.PI / 2)
  } else {
    m.cyl(dark, 0, 0, 0, 0.12, 0.59, Math.PI / 2)
    m.cyl('#e26431', 0, 0, -0.2, 0.13, 0.16, Math.PI / 2)
    m.cyl('#ffcc22', 0, 0, 0.34, 0.096, 0.14, Math.PI / 2)
  }
  m.mesh(parent)
}

// The turret and barrel pivot independently of the tracked chassis.
export function tank(parent: T.Group, b: Body) {
  const hull = new Model()
  const paint = b.hp ? '#778654' : '#3d3532'
  const plate = b.hp ? '#49593c' : '#292625'
  const stripe = b.hp ? '#ffbd37' : '#423b32'
  hull.box(plate, 0, -0.35, 0, 2.25, 1, 4.58)
  hull.box(paint, 0, 0.06, 0, 2.75, 0.48, 4.45)
  hull.box(paint, 0, -0.12, -2.2, 2.75, 0.45, 0.7, -0.6)
  for (const side of [-1, 1]) {
    hull.box(black, side * 1.11, -0.59, 0, 0.62, 1.02, 4.76)
    for (let i = -2; i <= 2; i++) {
      hull.cyl(plate, side * 1.43, -0.59, i * 0.9, 0.4, 0.09, 0, Math.PI / 2, 12)
      hull.cyl(steel, side * 1.49, -0.59, i * 0.9, 0.17, 0.05, 0, Math.PI / 2)
      hull.box(paint, side * 1.42, -0.06, i * 0.92, 0.14, 0.51, 0.87)
    }
    for (let i = -8; i <= 8; i++) hull.box(dark, side * 1.12, -1.04, i * 0.28, 0.69, 0.11, 0.15)
    hull.box(stripe, side * 1.03, 0.12, -2.45, 0.4, 0.12, 0.12)
    hull.box(b.hp ? '#fa4627' : black, side * 1.05, 0.04, 2.25, 0.41, 0.14, 0.12)
  }
  for (let i = 0; i < 5; i++) hull.box(black, 0, 0.31, 1.32 + i * 0.17, 1.52, 0.05, 0.09)
  hull.mesh(parent)
  const turret = new T.Group()
  turret.position.y = 0.77
  parent.add(turret)
  const armor = new Model()
  armor.cyl(plate, 0, -0.35, 0, 1.16, 0.26, 0, 0, 12)
  armor.cyl(paint, 0, -0.02, 0, 1.21, 0.57, 0, 0, 8, 0.81)
  armor.cyl(plate, 0.27, 0.31, 0.28, 0.47, 0.13)
  armor.box(black, 0.25, 0.42, 0, 0.57, 0.12, 0.18)
  armor.box(stripe, 0.25, 0.43, -0.098, 0.44, 0.07, 0.03)
  armor.mesh(turret)
  const barrel = new Model()
  for (const [z, r, length, color] of [
    [-1.3, 0.28, 0.75, plate],
    [-2.35, 0.17, 1.7, paint],
    [-3.26, 0.24, 0.52, dark],
    [-3.2, 0.25, 0.13, stripe],
    [-3.53, 0.16, 0.02, black],
  ] as const)
    barrel.cyl(color, 0, 0, z, r, length, Math.PI / 2)
  const gun = barrel.mesh(turret)
  return (yaw: number, pitch: number) => {
    turret.rotation.y = b.yaw - yaw
    gun.rotation.x = pitch - b.pitch
  }
}
