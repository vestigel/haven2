import * as T from 'three'
import { LAUNCH_PIECES } from '../shared/gravity.ts'
import { parts } from '../shared/map.ts'
import { isVehicle, type Body } from '../shared/state.ts'

const core = new T.MeshLambertMaterial({ color: '#174361', flatShading: true })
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
  mesh.add(new T.Mesh(new T.IcosahedronGeometry(0.71, 1), core), shell, ...rings)
  return (_dt: number, ball: Body) => {
    mesh.scale.setScalar(ball.w / 2)
    shell.visible = !!ball.holder
    for (const ring of rings) ring.visible = shell.visible
    if (!ball.holder) return
    const field = fields[ball.pieces!.length >= LAUNCH_PIECES ? 1 : 0]
    shell.material = field.shell
    for (const ring of rings) ring.material = field.ring
  }
}

const up = new T.Vector3(0, 1, 0)
const outward = new T.Vector3(0, 0, 1)
const normal = new T.Vector3()
const spin = new T.Quaternion()
const rotation = new T.Euler()

export function orientPiece(mesh: T.Group, b: Body, ball: Body) {
  // Work in the rotating frame so panels roll over the top without flipping.
  const part = b.kind === 'block' ? parts[b.source] : undefined
  const axis =
    isVehicle(b) || b.kind === 'pad' || part?.kind === 'floor' || part?.kind === 'roof' ? up : outward
  spin.setFromEuler(rotation.set(ball.pitch, -ball.yaw, 0, 'YXZ'))
  normal
    .set(b.x - ball.x, b.y - ball.y, b.z - ball.z)
    .normalize()
    .applyQuaternion(spin.invert())
  mesh.quaternion.setFromUnitVectors(axis, normal)
  mesh.rotateOnAxis(axis, b.id * 2.4)
  mesh.quaternion.premultiply(spin.invert())
  const span = part?.kind === 'pine' ? b.h * 2.2 : Math.max(b.w, b.h, b.d)
  mesh.scale.multiplyScalar(Math.min(1, Math.min(3, ball.w * 0.62) / span))
}
