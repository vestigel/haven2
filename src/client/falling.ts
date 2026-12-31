import { Quaternion, Vector3 } from 'three'
import { advanceDrop, type Topple } from '../shared/fall.ts'
import { GRAVITY } from '../shared/physics.ts'
import { add } from '../shared/math.ts'
import type { SceneState } from '../shared/state.ts'

// Between packets extrapolate each rigid section once, including its spin.
// New snapshots replace the whole set, so destroyed panels disappear at once.
export function predictFalls(scene: SceneState, src: SceneState, lead: number) {
  if (!src.falling?.size) {
    scene.falling = scene.toppling = undefined
    return
  }
  scene.falling = new Map()
  scene.toppling = new Map()
  const predicted = new Map<Topple, Topple>()
  for (const [id, drop] of src.falling) {
    scene.falling.set(id, advanceDrop(drop, lead))
    const tip = src.toppling?.get(id)
    if (!tip) continue
    let span = predicted.get(tip)
    if (!span) {
      span = tip
      const m = tip.motion
      if (m) {
        const axis = new Vector3().copy(m.spin)
        const angle = axis.length() * lead
        const q = new Quaternion()
          .setFromAxisAngle(axis.normalize(), angle)
          .multiply(new Quaternion().copy(m.rotation))
        const center = add(m.center, m.velocity, lead)
        center.y -= (GRAVITY * lead * lead) / 2
        span = { ...tip, motion: { ...m, center, rotation: q } }
      }
      predicted.set(tip, span)
    }
    scene.toppling.set(id, span)
  }
}
