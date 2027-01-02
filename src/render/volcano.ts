import * as T from 'three'
import { surface, terrainBottom, type Earth } from '../shared/map.ts'
import { random } from '../shared/math.ts'
import {
  BASE,
  BALL_RADIUS,
  PEAK,
  RIM,
  STREAMS,
  ballPosition,
  profile,
  streamAngle,
  streamReach,
  streamWidth,
  volcanoScale,
  volcanoShake,
  type Volcano,
} from '../shared/volcano.ts'
import { Model } from './shapes.ts'

type Vertex = [number, number, number]
const molten = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })

// Stagger the rings to break up the silhouette, retaining the same radial
// profile as the collision surface. The skirt closes exposed cuts and banks.
function mountain() {
  const m = new Model()
  const rng = random(3147)
  const segments = 64
  let inner: Vertex[] = []
  for (const radius of [0, 4, RIM, 9, 12, 16, 21, 27, 33, 39, BASE, BASE + 1]) {
    const ring: Vertex[] = []
    for (let i = 0; i < segments; i++) {
      const a = ((i + (rng() - 0.5) * 0.6) * Math.PI * 2) / segments
      const r = radius >= BASE ? BASE : radius > RIM ? radius + (rng() - 0.5) * 1.8 : radius
      const y =
        radius > BASE ? terrainBottom : profile(r) + (radius && radius < BASE ? (rng() - 0.5) * 0.42 : 0)
      ring.push([r * Math.cos(a), y, r * Math.sin(a)])
    }
    const palette =
      radius <= RIM
        ? ['#281e29', '#453039', '#51282b']
        : radius < 16
          ? ['#3a2b32', '#5a3736', '#784237', '#4c3332']
          : radius < 33
            ? ['#5d4946', '#443943', '#795346', '#624440']
            : ['#796354', '#97674b', '#634e49', '#765448']
    const color = () => palette[Math.floor(rng() * palette.length)]
    if (inner.length)
      for (let i = 0; i < segments; i++) {
        const j = (i + 1) % segments
        m.face(color(), inner[i], ring[j], ring[i])
        if (radius > 4) m.face(color(), inner[i], inner[j], ring[j])
      }
    inner = ring
  }
  return m
}

// A single dynamic mesh for all the streams. Bright pulses travel from the
// vent to the advancing front, with a cooler crust along each bank.
function channels() {
  const geometry = new T.BufferGeometry()
  const rows = BASE + 20
  const width = 5
  const position = new T.BufferAttribute(new Float32Array(rows * STREAMS * width * 3), 3)
  const colors = new T.BufferAttribute(new Float32Array(position.array.length), 3)
  geometry.setAttribute('position', position)
  geometry.setAttribute('color', colors)
  const index: number[] = []
  for (let i = 0; i < STREAMS; i++)
    for (let row = 1; row < rows; row++)
      for (let j = 1; j < width; j++) {
        const n = (i * rows + row) * width + j
        index.push(n - width - 1, n - width, n, n, n - 1, n - width - 1)
      }
  geometry.setIndex(index)
  const mesh = new T.Mesh(geometry, molten)
  mesh.frustumCulled = false
  const hot = new T.Color('#fff69b'),
    orange = new T.Color('#ff6500')
  const bank = new T.Color('#bc2112'),
    color = new T.Color()
  function draw(v: Volcano, earth: Earth) {
    const t = (earth.now - v.start) / 1000
    for (let i = 0; i < STREAMS; i++) {
      const reach = streamReach(v, i, earth.now)
      for (let row = 0; row < rows; row++) {
        const r = Math.min(reach, RIM - 0.4 + row)
        const angle = streamAngle(i, r)
        const half = streamWidth(i, r)
        const pulse = Math.sin(1.3 * r - 10 * t + i) * 0.24 + Math.cos(2.2 * r - 19 * t) * 0.21
        for (let j = 0; j < width; j++) {
          const side = (j - 2) / 2
          const a = angle + (side * half) / r
          const x = Math.cos(a) * r,
            z = Math.sin(a) * r
          const y = r <= BASE ? profile(r) : surface(v.x + x, v.z + z, earth, 0)
          const n = (i * rows + row) * width + j
          position.setXYZ(n, x, y + 0.16 + (1 - side * side) * (0.21 + pulse * 0.18), z)
          if (Math.abs(side) === 1) color.copy(bank)
          else color.copy(orange).lerp(hot, Math.max(0, 0.55 + pulse - Math.abs(side) * 0.94))
          colors.setXYZ(n, color.r, color.g, color.b)
        }
      }
    }
    position.needsUpdate = colors.needsUpdate = true
  }
  return { mesh, draw }
}

function model(scene: T.Scene) {
  const root = new T.Group()
  const cone = mountain().mesh(root, false)
  const streams = channels()
  const pool = new Model()
  pool.cyl('#ff4d08', 0, PEAK, 0, RIM + 0.1, 0.32, 0, 0, 48)
  pool.cyl('#ffbf18', 0, PEAK + 0.17, 0, RIM - 0.8, 0.08, 0, 0, 40)
  const vent = new T.Mesh(pool.geometry(), molten)
  const spray = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), new T.MeshBasicMaterial(), 256)
  spray.frustumCulled = false
  const transform = new T.Object3D()
  const tint = new T.Color()
  root.add(streams.mesh, vent, spray)
  scene.add(root)
  function ember(x: number, y: number, z: number, r: number, color: number) {
    transform.position.set(x, y, z)
    transform.scale.setScalar(r)
    transform.updateMatrix()
    spray.setMatrixAt(spray.count, transform.matrix)
    spray.setColorAt(spray.count++, tint.setHex(color))
  }
  return {
    draw(v: Volcano, earth: Earth) {
      const now = earth.now
      root.position.set(v.x, 0, v.z)
      cone.scale.y = volcanoScale(v, now)
      root.visible = cone.scale.y > 0
      const active = streamReach(v, 0, now) > 0
      streams.mesh.visible = vent.visible = active
      spray.count = 0
      if (active) {
        streams.draw(v, earth)
        const t = (now - v.start) * 0.001
        vent.position.y = 0.09 * Math.sin(t * 7)
        // Short fountains around the lip and a column of cooling ash.
        for (let i = 0; i < 60; i++) {
          const a = i * 2.4
          const f = (t * (0.5 + (i % 6) * 0.1) + i * 0.618) % 1
          const ash = i < 16
          const r = ash ? 2 + f * 8 : (5 + (i % 7)) * f
          const y = ash ? f * 38 : (28 + (i % 21)) * f * (1 - f)
          ember(
            Math.cos(a) * r + (ash ? 8 * f : 0),
            PEAK + y,
            Math.sin(a) * r,
            ash ? 6 * Math.sin(Math.PI * f) : 0.16 + (i % 5) * 0.12,
            ash ? (f > 0.5 ? 0x867776 : 0x594448) : i % 3 ? 0xff6a02 : 0xffe476,
          )
        }
      }
      for (const ball of v.balls)
        for (let i = 0; i < 9; i++) {
          const time = now - i * 32
          if (time < ball.start) break
          const p = ballPosition(v, ball, time)
          ember(
            p.x - v.x,
            p.y,
            p.z - v.z,
            BALL_RADIUS * (1 - i / 9),
            i === 0 ? 0xffeb66 : i < 4 ? 0xff7000 : 0xd93414,
          )
        }
      spray.instanceMatrix.needsUpdate = true
      if (spray.instanceColor) spray.instanceColor.needsUpdate = true
    },
    dispose() {
      scene.remove(root)
      for (const mesh of [cone, streams.mesh, vent, spray]) mesh.geometry.dispose()
      spray.material.dispose()
      spray.dispose()
    },
  }
}

export class VolcanoModels {
  private models: ReturnType<typeof model>[] = []
  draw(scene: T.Scene, earth: Earth, player: number) {
    let shake = 0
    for (const [i, v] of earth.volcanoes.entries()) {
      const m = (this.models[i] ??= model(scene))
      m.draw(v, earth)
      shake = Math.max(shake, volcanoShake(v, player, earth.now))
    }
    while (this.models.length > earth.volcanoes.length) this.models.pop()!.dispose()
    return shake
  }
}
