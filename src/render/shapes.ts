import * as T from 'three'

export const paint = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
const box = new T.BoxGeometry(),
  color = new T.Color(),
  v = new T.Vector3(),
  matrix = new T.Matrix4()
const cylinders = new Map<number, T.CylinderGeometry>()
type V = [number, number, number]
export class Model {
  xyz: number[] = []
  rgb: number[] = []
  index: number[] = []
  geom(
    g: T.BufferGeometry,
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    const start = this.xyz.length / 3,
      points = g.getAttribute('position')
    matrix.makeRotationFromEuler(new T.Euler(rx, ry, rz, 'YXZ'))
    color.set(c)
    for (let i = 0; i < points.count; i++) {
      v.fromBufferAttribute(points, i)
      v.set(v.x * w, v.y * h, v.z * d).applyMatrix4(matrix)
      this.xyz.push(v.x + x, v.y + y, v.z + z)
      this.rgb.push(color.r, color.g, color.b)
    }
    for (let i = 0; i < (g.index?.count ?? points.count); i++)
      this.index.push(start + (g.index ? g.index.getX(i) : i))
  }
  box(c: string, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
    this.geom(box, c, x, y, z, w, h, d, rx, ry, rz)
  }
  cyl(c: string, x: number, y: number, z: number, r: number, h: number, rx = 0, rz = 0, n = 10, top = 1) {
    const key = n * 100 + top
    if (!cylinders.has(key)) cylinders.set(key, new T.CylinderGeometry(top, 1, 1, n))
    this.geom(cylinders.get(key)!, c, x, y, z, r, h, r, rx, 0, rz)
  }
  face(c: string, ...points: V[]) {
    color.set(c)
    const start = this.xyz.length / 3
    points.forEach(([x, y, z], i) => {
      this.xyz.push(x, y, z)
      this.rgb.push(color.r, color.g, color.b)
      if (i >= 2) this.index.push(start, start + i - 1, start + i)
    })
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3))
    g.setIndex(this.index)
    g.computeVertexNormals()
    return g
  }
  mesh(parent: T.Object3D, cast = true) {
    const m = new T.Mesh(this.geometry(), paint)
    m.castShadow = cast
    m.receiveShadow = true
    parent.add(m)
    return m
  }
}
export function canvas(width: number, height: number, options?: CanvasRenderingContext2DSettings) {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c.getContext('2d', options)!
}
export function texture(ctx: CanvasRenderingContext2D) {
  const t = new T.CanvasTexture(ctx.canvas)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 1
  return t
}
export function sign(
  parent: T.Object3D,
  text: string,
  bg: string,
  fg: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  rot = 0,
  vertical = false,
) {
  const ctx = canvas(vertical ? 160 : 768, vertical ? 800 : 160)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.fillStyle = fg
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '900 122px sans-serif'
  if (vertical) [...text].forEach((letter, i) => ctx.fillText(letter, 80, 87 + i * 158))
  else ctx.fillText(text, 384, 86, 716)
  const m = new T.Mesh(
    new T.PlaneGeometry(w, h),
    new T.MeshBasicMaterial({ map: texture(ctx), side: T.DoubleSide }),
  )
  m.position.set(x, y, z)
  m.rotation.y = rot
  parent.add(m)
  return m
}
export function instances(
  parent: T.Object3D,
  model: Model | T.BufferGeometry,
  poses: { x: number; y: number; z: number; rot?: number; scale?: number }[],
  cast = true,
) {
  const m = new T.InstancedMesh(model instanceof Model ? model.geometry() : model, paint, poses.length)
  const temp = new T.Object3D()
  poses.forEach(({ x, y, z, rot, scale }, i) => {
    temp.position.set(x, y, z)
    temp.rotation.y = rot || 0
    temp.scale.setScalar(scale || 1)
    temp.updateMatrix()
    m.setMatrixAt(i, temp.matrix)
  })
  m.castShadow = cast
  m.receiveShadow = true
  parent.add(m)
  return m
}
