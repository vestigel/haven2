import * as T from 'three'
import { isNetRocket, MAX_PLAYERS, type SceneState } from '../shared/state.ts'
import type { Point } from '../shared/math.ts'

const duration = 0.55
const cyan = new T.Color('#24fff0')
const blue = new T.Color('#1162c9')
const up = new T.Vector3(0, 1, 0)

// Keep a short history of actual turns, even while the head is off screen.
// One instanced mesh covers all eight players and still depth-tests against roofs.
export class NetTrail {
  mesh = new T.InstancedMesh(
    new T.CylinderGeometry(1, 1, 1, 6),
    new T.MeshBasicMaterial({ fog: false, transparent: true, opacity: 0.85, depthWrite: false }),
    MAX_PLAYERS * 36,
  )
  private paths = new Map<number, { point: T.Vector3; time: number }[]>()
  private clock = 0
  private segment = new T.Object3D()
  private direction = new T.Vector3()
  private color = new T.Color()

  constructor() {
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  }

  draw(s: SceneState, eye: Point, dt: number) {
    this.clock += dt
    for (const b of s.bodies.values()) {
      if (!isNetRocket(b)) continue
      let path = this.paths.get(b.id)
      if (!path) {
        path = []
        this.paths.set(b.id, path)
      }
      const last = path.at(-1)
      if (!last || this.clock - last.time >= 1 / 60)
        path.push({ point: new T.Vector3(b.x, b.y, b.z), time: this.clock })
    }

    const mesh = this.mesh
    mesh.count = 0
    for (const [id, path] of this.paths) {
      while (path.length && this.clock - path[0].time > duration) path.shift()
      if (!path.length) this.paths.delete(id)
      for (let i = 1; i < path.length && mesh.count < mesh.instanceMatrix.count; i++) {
        const from = path[i - 1].point
        const to = path[i].point
        const length = this.direction.subVectors(to, from).length()
        if (length < 0.001) continue
        const age = (this.clock - path[i].time) / duration
        const radius = Math.max(0.15, to.distanceTo(eye) * 0.003) * (1 - age)
        const o = this.segment
        o.position.lerpVectors(from, to, 0.5)
        o.quaternion.setFromUnitVectors(up, this.direction.normalize())
        o.scale.set(radius, length + 0.02, radius)
        o.updateMatrix()
        mesh.setMatrixAt(mesh.count, o.matrix)
        mesh.setColorAt(mesh.count++, this.color.lerpColors(cyan, blue, age))
      }
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }
}
