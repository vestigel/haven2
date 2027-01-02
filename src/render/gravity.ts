import * as T from 'three'
import { LAUNCH_PIECES } from '../shared/gravity.ts'
import { surface, type Earth } from '../shared/map.ts'
import { clamp, random } from '../shared/math.ts'
import { GRAVITY } from '../shared/physics.ts'
import { colors, type Body, type Cloud } from '../shared/state.ts'
import { Model } from './shapes.ts'

// Bake a fixed amount of scenery into one unit ball. Pickups only change its scale.
function rubbleGeometry() {
  const model = new Model()
  model.geom(new T.IcosahedronGeometry(0.84, 1), '#374559', 0, 0, 0, 1, 1, 1)
  const walls = ['#ffe6c6', '#f49776', '#75c8b8', '#fada75', '#eeeeeb', '#bc9e89']
  const pane = new T.PlaneGeometry()
  const scraps = []
  const rand = random(42)
  const count = 72
  for (let i = 0; i < count; i++) {
    // Point local Z outwards, then twist each scrap around its surface normal.
    const pitch = Math.asin((2 * i + 1) / count - 1)
    const yaw = i * Math.PI * (3 - Math.sqrt(5))
    const roll = rand() * Math.PI * 2
    const rotation = new T.Euler(pitch, yaw, roll, 'YXZ')
    const boxes: { color: T.Color; offset: T.Vector3; size: T.Vector3 }[] = []
    function box(color: string, x: number, y: number, z: number, w: number, h: number, d: number) {
      boxes.push({
        color: new T.Color(color),
        offset: new T.Vector3(x, y, z),
        size: new T.Vector3(w, h, d || 0.01),
      })
      const center = new T.Vector3(x, y, z).applyEuler(rotation)
      // Windows are flat on the baked shell and thin boxes in the debris batch.
      if (d === 0) model.geom(pane, color, center.x, center.y, center.z, w, h, 1, pitch, yaw, roll)
      else model.box(color, center.x, center.y, center.z, w, h, d, pitch, yaw, roll)
    }
    if (i % 9 === 0) {
      // Car on its side, with a dark cab and two exposed wheels.
      box(colors[(i / 9) % colors.length], 0, 0, 0.88, 0.54, 0.11, 0.21)
      box('#213649', -0.02, 0.09, 0.88, 0.28, 0.08, 0.18)
      for (const x of [-0.17, 0.17]) box('#171d28', x, -0.05, 0.98, 0.1, 0.1, 0.05)
    } else if (i % 4 === 0) {
      box(i % 8 ? '#a95c3e' : '#687987', 0, 0, 0.88, 0.69, 0.14, 0.16)
    } else {
      const z = 0.8 + rand() * 0.07
      box(walls[Math.floor(rand() * walls.length)], 0, 0, z, 0.48, 0.35, 0.16)
      if (i % 3) for (const x of [-0.095, 0.095]) box('#37748a', x, 0, z + 0.085, 0.16, 0.19, 0)
    }
    const distance = boxes[0].offset.z
    for (const box of boxes) box.offset.z -= distance
    scraps.push({ boxes, distance, rotation: new T.Quaternion().setFromEuler(rotation) })
  }
  return { rubble: model.geometry(), scraps }
}

const { rubble, scraps } = rubbleGeometry()
const material = new T.MeshLambertMaterial({ vertexColors: true })
const fields = ['#56faff', '#c4ff52'].map((color) => ({
  ring: new T.MeshBasicMaterial({ color, fog: false }),
  shell: new T.ShaderMaterial({
    uniforms: { tint: { value: new T.Color(color) } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying float rim;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        rim = 1. - clamp(dot(normalize(normalMatrix * normal), normalize(-p.xyz)), 0., 1.);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 tint;
      varying float rim;
      void main() {
        gl_FragColor = vec4(tint, .055 + .85 * pow(rim, 2.6));
        #include <colorspace_fragment>
      }`,
  }),
}))

// Only the gravity gun projects a field around the cargo.
export function gravityField(mesh: T.Group) {
  const shell = new T.Mesh(new T.IcosahedronGeometry(1, 4), fields[0].shell)
  const rings = [0, 1, 2].map((i) => {
    const ring = new T.Mesh(new T.TorusGeometry(1, 0.012, 5, 64), fields[0].ring)
    ring.rotation.set((i * Math.PI) / 3, 0.6, 0)
    return ring
  })
  // World disposes each actor's geometry independently.
  mesh.add(new T.Mesh(rubble.clone(), material), shell, ...rings)
  return (_dt: number, ball: Body) => {
    mesh.scale.setScalar(ball.w / 2)
    shell.visible = !!ball.holder
    for (const ring of rings) ring.visible = shell.visible
    if (!ball.holder) return
    const count = ball.pieceCount ?? ball.pieces?.length ?? 0
    const field = fields[count >= LAUNCH_PIECES ? 1 : 0]
    shell.material = field.shell
    for (const ring of rings) ring.material = field.ring
  }
}

// Reuse the shell's layout, keeping each car and window panel together.
// One draw call covers all the fragments, independent of the cargo count.
const cube = new T.BoxGeometry()
const debrisMaterial = new T.MeshLambertMaterial()
const boxCount = scraps.reduce((n, scrap) => n + scrap.boxes.length, 0)
export function breakApart(cloud: Cloud, ball: NonNullable<Cloud['breakup']>) {
  const mesh = new T.InstancedMesh(cube, debrisMaterial, boxCount)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = false
  const radius = ball.w / 2
  const rotation = new T.Quaternion().setFromEuler(new T.Euler(ball.pitch, -ball.yaw, 0, 'YXZ'))
  const rand = random(cloud.building)
  const pieces = scraps.map(({ boxes, distance, rotation: local }) => {
    const pose = rotation.clone().multiply(local)
    const outward = new T.Vector3(0, 0, 1).applyQuaternion(pose)
    const pos = new T.Vector3(cloud.x, ball.y, cloud.z).addScaledVector(outward, distance * radius)
    const velocity = new T.Vector3(ball.vx * 0.14, ball.vy, ball.vz * 0.14)
    velocity.addScaledVector(outward, (2 + rand() * 3) * Math.sqrt(radius))
    const spin = (rand() - 0.5) * 9
    return { boxes, pose, pos, velocity, spin, landed: false, resting: 0 }
  })

  const step = 1 / 60
  let elapsed = 0
  const turn = new T.Quaternion()
  const axis = new T.Vector3(1, 0, 0)
  const normal = new T.Vector3()
  const up = new T.Vector3(0, 1, 0)
  const o = new T.Object3D()
  return {
    mesh,
    draw(age: number, earth: Earth) {
      if (!mesh.count) return
      while (elapsed + step <= age) {
        elapsed += step
        for (const piece of pieces) {
          const { pos, velocity, pose, boxes } = piece
          if (piece.resting && elapsed - piece.resting > 0.25) continue
          if (piece.landed) {
            // Tip onto the nearer flat face as the first bounce dies away.
            normal.set(0, 0, 1).applyQuaternion(pose)
            if (normal.y < 0) normal.negate()
            turn.setFromUnitVectors(normal, up).multiply(pose)
            pose.rotateTowards(turn, step * 7)
          } else pose.multiply(turn.setFromAxisAngle(axis, piece.spin * step))
          if (!piece.resting) {
            velocity.y -= GRAVITY * step
            pos.addScaledVector(velocity, step)
          }
          // Project the main box onto world Y so the first corner hits the
          // terrain before the center, even while the panel is tumbling.
          normal.copy(up).applyQuaternion(turn.copy(pose).invert()).multiply(boxes[0].size)
          const floor = surface(pos.x, pos.z, earth, pos.y) + (radius * normal.manhattanLength()) / 2
          if (piece.resting) {
            pos.y = floor
            continue
          }
          if (pos.y > floor) continue
          pos.y = floor
          if (piece.landed || velocity.y > -2) piece.resting = elapsed
          piece.landed = true
          velocity.multiplyScalar(0.28)
          velocity.y *= -0.7
        }
      }

      let index = 0
      for (const { boxes, pos, pose, resting } of pieces) {
        const scale = radius * (resting ? clamp((resting + 2.5 - age) / 0.7, 0, 1) : 1)
        if (!scale) continue
        o.quaternion.copy(pose)
        for (const box of boxes) {
          o.position.copy(box.offset).multiplyScalar(scale).applyQuaternion(pose).add(pos)
          o.position.y -= ((radius - scale) * boxes[0].size.z) / 2
          o.scale.copy(box.size).multiplyScalar(scale)
          o.updateMatrix()
          mesh.setMatrixAt(index, o.matrix)
          mesh.setColorAt(index++, box.color)
        }
      }
      mesh.visible = index > 0
      mesh.count = index
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    },
  }
}
