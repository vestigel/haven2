import * as T from 'three'
import { LAUNCH_PIECES } from '../shared/gravity.ts'
import { random } from '../shared/math.ts'
import { colors, type Body } from '../shared/state.ts'
import { Model } from './shapes.ts'

// Bake a fixed amount of scenery into one unit ball. Pickups only change its scale.
function rubbleGeometry() {
  const model = new Model()
  model.geom(new T.IcosahedronGeometry(0.84, 1), '#374559', 0, 0, 0, 1, 1, 1)
  const walls = ['#ffe6c6', '#f49776', '#75c8b8', '#fada75', '#eeeeeb', '#bc9e89']
  const pane = new T.PlaneGeometry(0.16, 0.19)
  const rand = random(42)
  const count = 72
  for (let i = 0; i < count; i++) {
    // Point local Z outwards, then twist each scrap around its surface normal.
    const pitch = Math.asin((2 * i + 1) / count - 1)
    const yaw = i * Math.PI * (3 - Math.sqrt(5))
    const roll = rand() * Math.PI * 2
    const rotation = new T.Euler(pitch, yaw, roll, 'YXZ')
    function box(color: string, x: number, y: number, z: number, w: number, h: number, d: number) {
      const center = new T.Vector3(x, y, z).applyEuler(rotation)
      model.box(color, center.x, center.y, center.z, w, h, d, pitch, yaw, roll)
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
      if (i % 3) {
        for (const x of [-0.095, 0.095]) {
          const center = new T.Vector3(x, 0, z + 0.085).applyEuler(rotation)
          model.geom(pane, '#37748a', center.x, center.y, center.z, 1, 1, 1, pitch, yaw, roll)
        }
      }
    }
  }
  return model.geometry()
}

const rubble = rubbleGeometry()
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
