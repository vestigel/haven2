import * as T from 'three'
import type { Earth } from '../shared/map.ts'
import { clamp, dist, type Point } from '../shared/math.ts'
import { cloudKey, COLLAPSE_DUST_MS, NUKE_DUST_MS, type Cloud } from '../shared/state.ts'
import { breakApart } from './gravity.ts'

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

export function dustProfile(cloud: Cloud, age: number) {
  if (cloud.building < 0) {
    const settled = clamp(age / NUKE_DUST_MS, 0, 1)
    return {
      r: cloud.radius * (0.5 + 0.8 * (1 - Math.exp(-age / 1800))),
      h: cloud.height * (1 - settled * 0.92),
      density: 1 - settled ** 2,
    }
  }
  // A low, fast ground surge followed by a slower rising billow.
  return {
    r: cloud.radius * (1 - 0.86 * Math.exp(-age / 570)),
    h: cloud.height * (1 - 0.96 * Math.exp(-age / 1250)),
    density: clamp(1 - (age - COLLAPSE_DUST_MS) / 1000, 0, 1),
  }
}

function dust(mesh: Layer, cloud: Cloud, age: number, eye: Point) {
  const { r, h, density } = dustProfile(cloud, age)
  for (let i = 0; i < mesh.count; i++) {
    const a = i * 2.4 + age * 0.00006
    const d = i ? r * (0.5 + 0.32 * (i % 2)) : 0
    const size = i ? 0.37 + 0.09 * Math.sin(4 * i + age * 0.001) : 1.08
    const y = i ? h * (0.27 + 0.09 * Math.sin(a)) : h * 0.31
    billow(mesh, i, Math.cos(a) * d, y, Math.sin(a) * d, r * size, h * size * 0.73, tint.set(sand[i % 4]))
  }
  const edge = Math.hypot(
    (eye.x - cloud.x) / r,
    (eye.z - cloud.z) / r,
    (eye.y - cloud.y - h * 0.31) / (h * 0.73),
  )
  // Several puffs can overlap the camera. Thin nearby layers so the
  // player's silhouette stays readable through the screen tint.
  const inside = clamp((1.35 - edge) * 2, 0, 1)
  finish(mesh, density * (0.22 - 0.15 * inside))
  return density * inside * 0.26
}

// Keep local labels visible. Distant labels should not give away a player
// behind the dense part of a cloud that has already risen to eye level.
export function obscured(clouds: Cloud[] | undefined, eye: Point, target: Point, now: number) {
  if (!clouds?.length || dist(eye, target) < 8) return false
  return clouds.some((c) => {
    if (c.building < 0) return false
    const { r, h, density } = dustProfile(c, Math.max(0, now - c.start))
    const dx = target.x - eye.x,
      dz = target.z - eye.z
    const t = clamp(((c.x - eye.x) * dx + (c.z - eye.z) * dz) / (dx * dx + dz * dz || 1), 0, 1)
    const y = eye.y + (target.y - eye.y) * t
    return (
      density > 0.35 &&
      y >= c.y - 0.3 &&
      y <= c.y + h &&
      Math.hypot(c.x - eye.x - dx * t, c.z - eye.z - dz * t) < r
    )
  })
}

export class Clouds {
  private bounds = new T.Sphere()
  private layers = new Map<string, { dust: Layer; plume?: Layer; debris?: ReturnType<typeof breakApart> }>()
  private veil: { hidden: boolean; style: { opacity: string } }
  constructor(veil: Clouds['veil'] = document.querySelector<HTMLElement>('#dust')!) {
    this.veil = veil
  }
  draw(scene: T.Scene, clouds: Cloud[] = [], eye: Point, now: number, frustum?: T.Frustum, earth?: Earth) {
    if (!clouds.length && !this.layers.size) return
    const old = new Set(this.layers.keys())
    let opacity = 0
    for (const c of clouds) {
      const nuke = c.building < 0
      const key = cloudKey(c)
      old.delete(key)
      let entry = this.layers.get(key)
      // One sweep through town can leave hundreds of overlapping clouds.
      // Bound their full expansion so turning back restores the correct age.
      // Ball fragments can fall or roll outside the original dust bounds.
      if (frustum && !nuke && !c.breakup) {
        this.bounds.center.copy(c)
        this.bounds.radius = Math.hypot(c.radius * 1.3, c.height * 1.2)
        if (!frustum.intersectsSphere(this.bounds) && dist(c, eye) > this.bounds.radius) {
          if (entry) entry.dust.visible = false
          continue
        }
      }
      if (!entry) {
        entry = { dust: layer(nuke ? 23 : 10, nuke), plume: nuke ? layer(88, true) : undefined }
        if (c.breakup && earth) {
          entry.debris = breakApart(c, c.breakup)
          scene.add(entry.debris.mesh)
        }
        this.layers.set(key, entry)
        for (const mesh of [entry.dust, entry.plume]) {
          if (!mesh) continue
          mesh.position.copy(c)
          scene.add(mesh)
        }
      }
      const age = Math.max(0, now - c.start)
      if (earth) entry.debris?.draw(age / 1000, earth)
      if (entry.plume) mushroom(entry.plume, age / 1000)
      opacity = Math.max(opacity, dust(entry.dust, c, age, eye))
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
      if (entry.debris) {
        scene.remove(entry.debris.mesh)
        entry.debris.mesh.dispose()
      }
      this.layers.delete(key)
    }
  }
}
