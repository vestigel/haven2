import * as T from 'three'
import { laserRange, playerEye } from '../shared/laserEyes.ts'
import { eyeFront, eyeHeight, eyeSpacing, robotScale } from '../shared/robot.ts'
import type { Point } from '../shared/math.ts'
import type { Body, PowerKind, SceneState } from '../shared/state.ts'
import { Model } from './shapes.ts'

const colors = {
  mob: '#ffaf19',
  freeze: '#25e7ff',
  night: '#bc84ff',
  robot: '#ff4944',
  winter: '#b4dcff',
  volcano: '#ff6824',
  eyes: '#ff296b',
}
const ink = '#0c1a34'
const unlit = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })

// Raised emblems on high-contrast, camera-facing tokens.
function emblem(kind: PowerKind) {
  const m = new Model()
  const color = colors[kind]
  const disc = (c: string, x: number, y: number, z: number, r: number) =>
    m.cyl(c, x, y, z, r, 0.04, Math.PI / 2, 0, 24)
  disc(ink, 0, 0, 0, 0.62)
  disc(color, 0, 0, 0.03, 0.58)
  disc(ink, 0, 0, 0.06, 0.49)
  if (kind === 'night') {
    disc(color, -0.04, 0, 0.09, 0.34)
    disc(ink, 0.105, 0.11, 0.12, 0.29)
    m.box('#fffdd2', 0.21, 0.09, 0.15, 0.1, 0.1, 0.04, 0, 0, 0.78)
  } else if (kind === 'mob') {
    for (const k of [-1, 1, 0]) {
      const c = k ? color : '#ffffff'
      disc(c, k * 0.25, 0.13, 0.09, 0.103)
      m.box(c, k * 0.25, -0.11, 0.09, 0.19, k ? 0.2 : 0.32, 0.05)
    }
  } else if (kind === 'volcano') {
    m.face(color, [-0.4, -0.26, 0.1], [0.4, -0.26, 0.1], [0.14, 0.1, 0.1], [-0.14, 0.1, 0.1])
    m.face('#ffed89', [-0.12, 0.1, 0.12], [0, -0.13, 0.12], [0.12, 0.1, 0.12])
    for (const k of [-1, 0, 1]) disc('#ffed89', k * 0.18, k ? 0.23 : 0.34, 0.1, 0.058)
  } else if (kind === 'eyes') {
    for (const k of [-1, 1]) {
      m.box('#ffffff', k * 0.2, 0.1, 0.1, 0.28, 0.12, 0.03, 0, 0, k * 0.35)
      m.box(color, k * 0.2, -0.1, 0.13, 0.078, 0.48, 0.03, 0, 0, k * 0.22)
    }
  } else if (kind === 'robot') {
    m.box(color, 0, 0, 0.1, 0.66, 0.44, 0.05)
    for (const k of [-1, 1]) {
      m.box('#ffffff', 0.16 * k, 0.05, 0.13, 0.19, 0.1, 0.03, 0, 0, k * 0.28)
      m.box(color, 0.24 * k, 0.26, 0.11, 0.05, 0.17, 0.04)
    }
    m.box(ink, 0, -0.125, 0.14, 0.31, 0.054, 0.03)
  } else if (kind === 'freeze') {
    m.box(color, 0, 0, 0.1, 0.5, 0.5, 0.065, 0, 0, -0.18)
    m.box('#ffffff', -0.105, 0.1, 0.15, 0.065, 0.25, 0.03, 0, 0, -0.96)
    m.box('#ffffff', 0.02, 0.02, 0.15, 0.04, 0.29, 0.03, 0, 0, -0.96)
  } else {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3
      m.box(color, 0, 0, 0.1, 0.058, 0.77, 0.04, 0, 0, a)
      disc('#ffffff', Math.sin(a) * 0.33, Math.cos(a) * 0.33, 0.13, 0.06)
    }
  }
  return m.geometry()
}

function laser(width: number) {
  const beam = new T.Group()
  for (const halo of [true, false]) {
    const radius = halo ? width : width * 0.31
    const geo = new T.CylinderGeometry(radius, radius, 1, 8).translate(0, 0.5, 0)
    beam.add(
      new T.Mesh(
        geo,
        new T.MeshBasicMaterial({
          color: halo ? '#ff0836' : '#fff1ca',
          transparent: halo,
          opacity: halo ? 0.52 : 1,
          depthWrite: !halo,
        }),
      ),
    )
  }
  return beam
}

function sentinel() {
  const root = new T.Group()
  root.visible = false
  root.scale.setScalar(robotScale)
  const exhaust = new Model()
  const armor = '#ebebe2',
    plate = '#465672',
    trim = '#ff5024'
  const m = new Model(),
    lights = new Model()
  m.box(plate, 0, 6.4, 0, 3.3, 1.5, 2.6)
  m.cyl(ink, 0, 7.5, 0, 1.35, 1.6)
  m.box(armor, 0, 9.3, 0, 4.8, 2.7, 3.15)
  m.box(plate, 0, 9.8, -1.4, 4.9, 1.4, 0.65)
  m.cyl(ink, 0, 9, -1.65, 1, 0.5, Math.PI / 2)
  lights.cyl(trim, 0, 9, -1.94, 0.72, 0.16, Math.PI / 2)
  lights.cyl('#fff2ae', 0, 9, -2.04, 0.4, 0.1, Math.PI / 2)
  m.box(ink, 0, 11, 0, 2, 1, 1.8)
  m.box(armor, 0, eyeHeight, 0, 3.5, 2.2, 2.75)
  m.box(ink, 0, eyeHeight, -1.32, 3.6, 1.12, 0.48)
  const beams: T.Group[] = []
  const legs: T.Mesh[] = []
  for (const k of [-1, 1]) {
    m.box(plate, k * 1.7, 13.2, 0, 0.2, 2.1, 0.32, 0, 0, -k * 0.2)
    m.box(trim, k * 1.84, 13.98, 0, 0.23, 0.38, 0.35, 0, 0, -k * 0.2)
    m.cyl(plate, k * 3.1, 9.63, 0, 1.29, 1.74, 0, Math.PI / 2)
    m.box(armor, k * 3.32, 10.05, 0, 1.95, 1.7, 3.6)
    m.box(trim, k * 3.32, 10.05, -1.83, 1.94, 0.35, 0.12)
    m.cyl(ink, k * 3.35, 8.2, 0, 0.58, 2.8)
    m.box(plate, k * 3.35, 6.52, -0.1, 1.65, 2.44, 1.8, 0.15)
    m.box(ink, k * 3.35, 4.95, -0.4, 1.32, 0.95, 1.6)
    const leg = new Model()
    leg.box(ink, k * 1.14, 4.8, 0, 1.36, 2.33, 1.64)
    leg.box(armor, k * 1.19, 3.08, 0, 1.8, 2.8, 2.3)
    leg.box(plate, k * 1.19, 3.65, -1.04, 1.56, 1.14, 0.47)
    leg.cyl(ink, k * 1.19, 1.58, 0, 0.88, 0.64)
    leg.cyl('#ff7134', k * 1.19, 0.77, 0, 0.72, 1.23, Math.PI, 0, 10, 0.23)
    const limb = leg.mesh(root, false)
    limb.geometry.translate(0, -5.8, 0)
    limb.position.y = 5.8
    legs.push(limb)
    // Concentric, downward-pointing jets anchored to the leg nozzles.
    exhaust.cyl('#ff5720', k * 1.19, -1.8, 0, 0.69, 3.6, Math.PI, 0, 10, 0)
    exhaust.cyl('#ffeb8d', k * 1.19, -1.1, 0, 0.76, 2.2, Math.PI, 0, 10, 0)
    exhaust.cyl('#fffbe6', k * 1.19, -0.58, 0, 0.8, 1.16, Math.PI, 0, 10, 0)
    lights.cyl('#ff1438', k * eyeSpacing, eyeHeight, -eyeFront, 0.45, 0.18, Math.PI / 2)
    lights.cyl('#fff1be', k * eyeSpacing, eyeHeight, -eyeFront - 0.1, 0.24, 0.06, Math.PI / 2)
    const beam = laser(0.27)
    beam.position.set(k * eyeSpacing, eyeHeight, -eyeFront)
    beams.push(beam)
    root.add(beam)
  }
  const jets = new T.Mesh(exhaust.geometry(), unlit)
  jets.position.y = 0.55
  root.add(jets)
  m.mesh(root, false)
  root.add(new T.Mesh(lights.geometry(), unlit))
  const delta = new T.Vector3(),
    up = new T.Vector3(0, 1, 0)
  return {
    root,
    draw(b: Body, aim: Point | undefined, now: number) {
      root.position.copy(b)
      root.position.y -= b.h / 2
      root.visible = true
      root.rotation.y = -b.yaw
      const walking = b.grounded && Math.hypot(b.vx, b.vz) > 0.1
      for (const [i, leg] of legs.entries()) {
        const phase = now * 0.004 + i * Math.PI
        leg.rotation.x = walking ? 0.22 * Math.sin(phase) : 0
        leg.position.y = 5.8 + (walking ? Math.max(0, Math.cos(phase)) * 0.42 : 0)
      }
      jets.visible = !b.grounded
      jets.scale.y = 1.2 + 0.14 * Math.sin(now * 0.063) + 0.09 * Math.sin(now * 0.097)
      for (const beam of beams) {
        beam.visible = !!aim
        if (!aim) continue
        delta
          .copy(aim)
          .sub(root.position)
          .applyAxisAngle(up, b.yaw)
          .divideScalar(robotScale)
          .sub(beam.position)
        beam.scale.y = delta.length()
        beam.quaternion.setFromUnitVectors(up, delta.normalize())
      }
    },
  }
}

export class PowerModels {
  private badges = new Map<PowerKind, T.BufferGeometry>()
  private tokens: T.Mesh[] = []
  private beams: T.Group[] = []
  private robots: ReturnType<typeof sentinel>[] = []
  draw(scene: T.Scene, state: SceneState, eye: Point, dt: number, now: number) {
    let count = 0
    for (const drop of state.drops ?? []) {
      let geometry = this.badges.get(drop.kind)
      if (!geometry) this.badges.set(drop.kind, (geometry = emblem(drop.kind)))
      let mesh = this.tokens[count]
      if (!mesh) {
        this.tokens.push((mesh = new T.Mesh(geometry, unlit)))
        scene.add(mesh)
      }
      mesh.geometry = geometry
      mesh.visible = true
      const phase = now * 0.003 + drop.x
      mesh.position.set(drop.x, drop.y + Math.sin(phase) * 0.16, drop.z)
      mesh.rotation.set(0, Math.atan2(eye.x - drop.x, eye.z - drop.z), Math.sin(phase) * 0.12)
      count++
    }
    for (let i = count; i < this.tokens.length; i++) this.tokens[i].visible = false
    count = 0
    let active = 0
    for (const power of state.powers ?? []) {
      if (power.beam && power.beam.until > now) {
        const player = state.bodies.get(power.owner)
        if (!player?.hp) continue
        for (const side of [-1, 1]) {
          let beam = this.beams[active++]
          if (!beam) {
            this.beams.push((beam = laser(0.072)))
            scene.add(beam)
          }
          beam.visible = true
          beam.position.copy(playerEye(player, side))
          beam.scale.y = laserRange
          beam.quaternion.setFromUnitVectors(beam.up, new T.Vector3().copy(power.beam.direction))
        }
      }
      if (!power.robot) continue
      const b = state.bodies.get(power.robot.id)
      if (!b) continue
      let model = this.robots[count]
      if (!model) {
        this.robots.push((model = sentinel()))
        scene.add(model.root)
      }
      model.draw(b, power.robot.aim, now)
      count++
    }
    for (let i = active; i < this.beams.length; i++) this.beams[i].visible = false
    for (let i = count; i < this.robots.length; i++) this.robots[i].root.visible = false
  }
}
