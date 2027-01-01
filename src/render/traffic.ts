import * as T from 'three'
import { CAR_HEIGHT, colors, isNetRocket, skinTones, type Body, type SceneState } from '../shared/state.ts'
import { shirts } from './people.ts'

export function drawDistance(s: SceneState, b: Body) {
  if (isNetRocket(b)) return Infinity
  // The vehicle replaces its driver's avatar on screen.
  if (b.kind === 'player' || b.kind === 'drone' || (b.owner && s.bodies.get(b.owner)?.ride === b.id))
    return 190
  if (b.kind === 'train') return 180
  return b.kind === 'npc' ? 46 : 95
}

// Render distant pedestrians and traffic together. All boxes share one geometry,
// one material and one draw call. Close actors keep their articulated models.
export class Traffic {
  mesh = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshLambertMaterial(), 1400)
  private root = new T.Object3D()
  private piece = new T.Object3D()
  private matrix = new T.Matrix4()
  private color = new T.Color()
  constructor() {
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.count = 0
  }
  private box(color: string, x: number, y: number, z: number, w: number, h: number, d: number) {
    const m = this.mesh,
      i = m.count++
    this.piece.position.set(x, y, z)
    this.piece.scale.set(w, h, d)
    this.piece.updateMatrix()
    this.matrix.multiplyMatrices(this.root.matrix, this.piece.matrix)
    m.setMatrixAt(i, this.matrix)
    m.setColorAt(i, this.color.set(color))
  }
  add(b: Body, distance: number, low: boolean) {
    if (this.mesh.count + 12 > this.mesh.instanceMatrix.count) return false
    const person =
      b.kind === 'npc' && b.hp && !b.aggressor && !b.stun && !b.holder && distance > (low ? 17 : 29)
    const car = b.kind === 'car' && !b.boosting && distance > (low ? 25 : 42)
    const train = b.kind === 'train' && distance > (low ? 55 : 95)
    if (!person && !car && !train) return false
    this.root.position.copy(b)
    this.root.scale.y = car ? b.h / CAR_HEIGHT : 1
    this.root.rotation.set(b.pitch, -b.yaw, b.roll, 'YXZ')
    this.root.updateMatrix()
    if (person) {
      const shirt = shirts[b.style]
      this.box(shirt, 0, 0.21, 0, 0.57, 0.64, 0.39)
      this.box(skinTones[(b.id * 5) % skinTones.length], 0, 0.67, 0, 0.36, 0.37, 0.36)
      this.box('#372632', 0, 0.85, 0.02, 0.37, 0.13, 0.37)
      const swing = Math.sin((b.x + b.z) * 4) * 0.14
      for (const k of [-1, 1]) {
        this.box(shirt, k * 0.34, 0.09, -k * swing, 0.18, 0.58, 0.26)
        this.box('#27304a', k * 0.16, -0.48, k * swing, 0.24, 0.77, 0.29)
        this.box('#fff5db', k * 0.16, -0.84, k * swing - 0.05, 0.24, 0.14, 0.38)
      }
    } else if (car) {
      const paint = b.hp ? colors[b.style] : '#3d3532'
      this.box(paint, 0, -0.06, 0, 1.98, 0.67, 4.32)
      this.box('#213649', 0, 0.47, 0.15, 1.7, 0.47, 2.05)
      this.box(paint, 0, 0.72, 0.15, 1.75, 0.1, 1.8)
      for (const k of [-1, 1]) {
        this.box('#fff1ce', k * 0.68, 0.06, -2.17, 0.5, 0.16, 0.08)
        this.box('#ff302a', k * 0.68, 0.06, 2.17, 0.5, 0.16, 0.08)
        this.box('#151922', 0, -0.36, k * 1.35, 2.12, 0.76, 0.76)
      }
    } else {
      this.box(b.style ? '#f3ead1' : '#e93824', 0, 0.28, 0, 3.54, 3.18, 11.73)
      this.box('#283547', 0, 0.68, 0, 3.6, 0.96, 11.78)
      this.box('#ff5032', 0, -0.85, 0, 3.6, 0.64, 11.8)
      this.box('#252d39', 0, -1.51, 0, 3.5, 0.8, 11.55)
    }
    return true
  }
  finish() {
    this.mesh.visible = !!this.mesh.count
    for (const attr of [this.mesh.instanceMatrix, this.mesh.instanceColor])
      if (attr && this.mesh.count) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, this.mesh.count * attr.itemSize)
        attr.needsUpdate = true
      }
  }
}
