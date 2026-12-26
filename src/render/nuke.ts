import * as T from 'three'
import { NUKE_BLAST, type Nuke } from '../shared/state.ts'
import type { Point } from '../shared/math.ts'
import { Model } from './shapes.ts'

const gold = '#ffd522',
  ink = '#191b21'
function pickup() {
  const m = new Model()
  m.cyl(ink, 0, 0, 0, 0.56, 0.2, Math.PI / 2, 0, 32)
  m.cyl(gold, 0, 0, 0, 0.5, 0.225, Math.PI / 2, 0, 32)
  m.cyl(ink, 0, 0, 0, 0.08, 0.24, Math.PI / 2, 0, 16)
  for (const z of [-0.118, 0.118]) {
    const point = (a: number, r: number): [number, number, number] => [Math.cos(a) * r, Math.sin(a) * r, z]
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 8; j++) {
        const a = ((i * 16 + j) * Math.PI) / 24,
          b = a + Math.PI / 24
        m.face(ink, point(a, 0.13), point(b, 0.13), point(b, 0.42), point(a, 0.42))
      }
    }
  }
  return new T.Mesh(m.geometry(), new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }))
}

function warhead() {
  const m = new Model()
  m.cyl('#414d42', 0, 0, 0, 0.8, 3.25)
  m.cyl(ink, 0, -2, 0, 0.8, 0.9, Math.PI, 0, 12, 0.22)
  m.cyl(gold, 0, -1.32, 0, 0.82, 0.28)
  m.cyl('#ff5025', 0, 1.72, 0, 0.63, 0.32)
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    m.box(ink, Math.sin(a), 1.24, Math.cos(a), 0.14, 1.4, 1.22, 0, a)
  }
  return new T.Mesh(m.geometry(), new T.MeshLambertMaterial({ vertexColors: true }))
}

export class NuclearEffects {
  token = pickup()
  drop = this.token.clone()
  bomb = warhead()
  private fireball = new T.Mesh(
    new T.IcosahedronGeometry(1, 2),
    new T.MeshBasicMaterial({ color: '#fff7ba', transparent: true, fog: false, depthWrite: false }),
  )
  private ring = new T.Mesh(
    new T.RingGeometry(0.94, 1, 64),
    new T.MeshBasicMaterial({
      color: '#ffde71',
      fog: false,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  )
  private age = Infinity
  constructor(scene: T.Scene) {
    this.ring.rotation.x = -Math.PI / 2
    scene.add(this.token, this.drop, this.bomb, this.ring, this.fireball)
  }
  blast(p: Point) {
    this.age = 0
    this.ring.position.copy(p)
    this.fireball.position.copy(p)
  }
  draw(dt: number, hidden?: Nuke, dropped?: Nuke) {
    this.bomb.visible = false
    for (const [token, n] of [
      [this.token, hidden],
      [this.drop, dropped],
    ] as const) {
      token.visible = !!n && !n.target
      if (!n) continue
      if (n.target) {
        this.bomb.visible = true
        this.bomb.position.set(n.x, n.y + n.remaining * 0.04, n.z)
      } else {
        token.rotation.y += dt * 1.5
        token.position.set(n.x, n.y + 0.14 * Math.sin(token.rotation.y * 2), n.z)
      }
    }
    this.age += dt
    const t = this.age / 2.4
    this.ring.visible = this.fireball.visible = t < 1
    if (t < 1) {
      this.ring.scale.setScalar(1 + NUKE_BLAST * 2.1 * Math.sqrt(t))
      this.ring.material.opacity = 1 - t
      this.fireball.scale.setScalar(NUKE_BLAST * (1 - Math.exp(-t * 6)))
      this.fireball.position.y = this.ring.position.y + t * 41
      this.fireball.material.color.setRGB(1, 0.93 - 0.85 * t, 0.46 * (1 - t))
      this.fireball.material.opacity = 1 - t ** 2
    }
  }
}
