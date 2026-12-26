import * as T from 'three'
import { clamp, type Point } from '../shared/math.ts'
import { COLLAPSE_DUST_MS, NUKE_DUST_MS, type Cloud } from '../shared/state.ts'

const puff = new T.IcosahedronGeometry(1, 1)
const pose = new T.Object3D()
const tint = new T.Color()
const hot = new T.Color('#ff811e')
const ash = ['#665951', '#9d8c78', '#584945', '#80726a']
const sand = ['#c8af91', '#afa190', '#ddc8ad', '#baa38a']

// Each layer uses a single draw call. Expansion is a function of room time,
// so clients joining during a cloud see the same stage of the blast.
function layer(count: number, nuclear: boolean) {
  const material = new T.MeshLambertMaterial({ transparent: true, fog: !nuclear, flatShading: true })
  const mesh = new T.InstancedMesh(puff, material, count)
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  return mesh
}
type Layer = ReturnType<typeof layer>
function billow(
  mesh: Layer,
  i: number,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  color: T.Color,
) {
  pose.position.set(x, y, z)
  pose.rotation.set(0, i * 2.4, 0)
  pose.scale.set(r, h, r)
  pose.updateMatrix()
  mesh.setMatrixAt(i, pose.matrix)
  mesh.setColorAt(i, color)
}
function finish(mesh: Layer, opacity: number) {
  mesh.visible = opacity > 0
  mesh.material.opacity = opacity
  mesh.material.depthWrite = opacity >= 0.99
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
}

function mushroom(mesh: Layer, t: number) {
  if (t > 42) {
    mesh.visible = false
    return
  }
  const rise = 1 - Math.exp(-t * 0.52)
  const height = 9 + rise * 102 + 0.74 * t
  const width = 8 + rise * 44 + 0.48 * t
  const heat = Math.exp(-t * 0.29)
  mesh.material.emissive.copy(hot).multiplyScalar(heat * 1.6)
  for (let i = 0; i < mesh.count; i++) {
    const a = i * 2.4 + t * 0.035
    const stem = i < 24
    const u = stem ? i / 24 : (i - 24) / (mesh.count - 24)
    const d = stem ? width * 0.075 : Math.sqrt(u) * width * 0.79
    const y = stem ? u * height : height + width * (0.26 - 0.34 * u + Math.sin(3 * i + t * 0.42) * 0.07)
    const r = width * (stem ? 0.19 + 0.15 * (1 - u) ** 4 : 0.3 + 0.08 * Math.sin(i * 5))
    tint.set(ash[i % ash.length]).lerp(hot, heat)
    billow(mesh, i, Math.cos(a) * d, y, Math.sin(a) * d, r, r * (stem ? 1.3 : 0.87), tint)
  }
  finish(mesh, clamp((42 - t) / 12, 0, 1))
}

// The pressure front spreads along the landing surface before dust lofts.
// Use the same envelope for the meshes, camera veil and nameplates.
export function collapseEnvelope(cloud: Cloud, age: number) {
  const t = Math.max(0, age) / 1000
  const spread = 1 - Math.exp(-t * 1.8)
  const rise = 1 - Math.exp(-t * 0.85)
  const settle = clamp((age - 3000) / (COLLAPSE_DUST_MS - 3000), 0, 1)
  const fade = clamp((COLLAPSE_DUST_MS + 1000 - age) / 3000, 0, 1)
  return {
    r: cloud.radius * (0.18 + 0.82 * spread + 0.12 * settle),
    h: cloud.height * (0.03 + 0.97 * rise) * (1 - 0.64 * settle),
    opacity: (1 - Math.exp(-t * 3)) * fade,
  }
}

function dust(mesh: Layer, cloud: Cloud, age: number) {
  if (cloud.building >= 0) {
    const envelope = collapseEnvelope(cloud, age)
    const { r, h, opacity } = envelope
    for (let i = 0; i < mesh.count; i++) {
      const t = Math.max(0, age * 0.001 - (i % 6) * 0.095)
      const growth = 1 - Math.exp(-2.8 * t)
      const a = i * 2.4 + 0.06 * Math.sin(i + t)
      const d = r * (0.22 + (i % 4) * 0.2) * growth
      const size = (0.37 + 0.08 * Math.sin(i * 4 + t)) * growth
      const y = h * (0.16 + 0.26 * (1 - Math.exp(-t)) + 0.1 * Math.sin(a + t * 0.8))
      billow(mesh, i, Math.cos(a) * d, y, Math.sin(a) * d, r * size, h * size, tint.set(sand[i % 4]))
    }
    finish(mesh, opacity)
    return envelope
  }
  const settled = clamp(age / NUKE_DUST_MS, 0, 1)
  const r = cloud.radius * (0.5 + 0.8 * (1 - Math.exp(-age / 1800)))
  const h = cloud.height * (1 - settled * 0.92)
  const opacity = 0.84 * (1 - settled ** 2)
  for (let i = 0; i < mesh.count; i++) {
    const a = i * 2.4 + age * 0.00006
    const d = i ? r * (0.5 + 0.32 * (i % 2)) : 0
    const size = i ? 0.37 + 0.09 * Math.sin(4 * i + age * 0.001) : 1.08
    const y = i ? h * (0.27 + 0.09 * Math.sin(a)) : h * 0.31
    billow(mesh, i, Math.cos(a) * d, y, Math.sin(a) * d, r * size, h * size * 0.73, tint.set(sand[i % 4]))
  }
  finish(mesh, opacity)
  return { r, h, opacity }
}

// Hide projected nameplates behind the dense part of a collapse as well.
export function obscured(clouds: Cloud[] | undefined, eye: Point, target: Point, now: number) {
  return clouds?.some((c) => {
    if (c.building < 0) return false
    const { r, h, opacity } = collapseEnvelope(c, now - c.start)
    if (opacity < 0.25) return false
    const dx = target.x - eye.x,
      dz = target.z - eye.z
    const t = clamp(((c.x - eye.x) * dx + (c.z - eye.z) * dz) / (dx * dx + dz * dz || 1), 0, 1)
    const y = eye.y + (target.y - eye.y) * t
    return y >= c.y - 0.5 && y <= c.y + h && Math.hypot(c.x - eye.x - dx * t, c.z - eye.z - dz * t) < r
  })
}

export class Clouds {
  private layers = new Map<string, { dust: Layer; plume?: Layer }>()
  private veil = document.querySelector<HTMLElement>('#dust')!
  draw(scene: T.Scene, clouds: Cloud[] = [], eye: Point, now: number) {
    if (!clouds.length && !this.layers.size) return
    const old = new Set(this.layers.keys())
    let opacity = 0
    for (const c of clouds) {
      const nuke = c.building < 0
      const key = c.building + '/' + c.start
      old.delete(key)
      let entry = this.layers.get(key)
      if (!entry) {
        entry = { dust: layer(23, nuke), plume: nuke ? layer(88, true) : undefined }
        this.layers.set(key, entry)
        for (const mesh of [entry.dust, entry.plume]) {
          if (!mesh) continue
          mesh.position.copy(c)
          scene.add(mesh)
        }
      }
      const age = Math.max(0, now - c.start)
      if (entry.plume) mushroom(entry.plume, age / 1000)
      const { r, h, opacity: alpha } = dust(entry.dust, c, age)
      const edge = Math.hypot((eye.x - c.x) / r, (eye.z - c.z) / r, (eye.y - c.y - h * 0.31) / (h * 0.73))
      opacity = Math.max(opacity, alpha * clamp((1.13 - edge) * 7, 0, 1))
    }
    this.veil.hidden = opacity === 0
    this.veil.style.opacity = String(opacity)
    for (const key of old) {
      const entry = this.layers.get(key)!
      for (const mesh of [entry.dust, entry.plume]) {
        if (!mesh) continue
        scene.remove(mesh)
        mesh.material.dispose()
        mesh.dispose()
      }
      this.layers.delete(key)
    }
  }
}
