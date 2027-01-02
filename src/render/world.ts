import { underwater } from '../shared/earth.ts'
import * as T from 'three'
import { surface, mapWidth, mapDepth, parts, type Earth } from '../shared/map.ts'
import { dist, type Point } from '../shared/math.ts'
import {
  NUKE_BLAST,
  powerOn,
  isNetRocket,
  isVehicle,
  CAR_HEIGHT,
  camera,
  type Body,
  type Effect,
  type SceneState,
  type Input,
} from '../shared/state.ts'
import { architecture, partModel } from './architecture.ts'
import { gravityField } from './gravity.ts'
import { landscape } from './landscape.ts'
import { Clouds } from './clouds.ts'
import { NetTrail } from './netTrail.ts'
import { NuclearEffects } from './nuke.ts'
import { tank, car, train, prop } from './vehicles.ts'
import { Weather } from './weather.ts'
import { PowerModels } from './powerups.ts'
import { VolcanoModels } from './volcano.ts'
import { person } from './people.ts'
import { canvas, texture } from './shapes.ts'
import { drawDistance, Traffic } from './traffic.ts'
import { Resolution } from './resolution.ts'

type Actor = {
  aim?: ReturnType<typeof tank>
  mesh: T.Group
  key: string
  update?: (dt: number, b: Body, earth: Earth, night: boolean, frozen: boolean, lasers: boolean) => void
}
const vec = (p: Point) => new T.Vector3(p.x, p.y, p.z)
// Antialiasing is fixed when the context is created. Check a small temporary
// context first so a software renderer doesn't pay for multisampling.
function softwareRendering() {
  const probe = document.createElement('canvas')
  probe.width = probe.height = 1
  const gl = probe.getContext('webgl2', { powerPreference: 'high-performance' })
  if (!gl) return false
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  const software =
    !!ext && /swiftshader|llvmpipe|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return software
}
export function aimView(view: T.PerspectiveCamera, yaw: number, pitch: number) {
  // At a vertical aim the forward vector alone loses yaw. Keep the lateral
  // axis tied to the controls through both poles, including on touch.
  view.rotation.set(pitch, -yaw, 0, 'YXZ')
}
export class World {
  renderer: T.WebGLRenderer
  scene = new T.Scene()
  nuclear = new NuclearEffects(this.scene)
  clouds = new Clouds()
  view = new T.PerspectiveCamera(60, 1, 0.075, Math.hypot(mapWidth, mapDepth) + 240)
  sun = new T.DirectionalLight('#fff0d9', 2.34)
  actors = new Map<number, Actor>()
  buildings: ReturnType<typeof architecture>
  terrain: ReturnType<typeof landscape>
  traffic = new Traffic()
  netTrail = new NetTrail()
  frustum = new T.Frustum()
  projection = new T.Matrix4()
  bounds = new T.Sphere()
  waterFog = new T.FogExp2(0x1c939c, 0.115)
  weather: Weather
  powers = new PowerModels()
  volcanoes = new VolcanoModels()
  shadows: T.InstancedMesh
  sparks: T.InstancedMesh
  effects: { pos: T.Vector3; v: T.Vector3; color: T.Color; size: number; life: number; smoke: boolean }[] = []
  trails: { line: T.Line; life: number }[] = []
  shake = 0
  software: boolean
  resolution = new Resolution()
  low: boolean
  constructor(el: HTMLCanvasElement, low: boolean) {
    this.software = softwareRendering()
    this.low = low = low || this.software
    const context = el.getContext('webgl2', {
      antialias: !low && devicePixelRatio <= 1,
      powerPreference: 'high-performance',
      alpha: false,
    })
    if (!context) {
      document.querySelector('#loading small')!.textContent =
        'WebGL 2 is required. Enable hardware acceleration or try another browser.'
      throw new Error('WebGL 2 unavailable')
    }
    this.renderer = new T.WebGLRenderer({
      canvas: el,
      context,
    })
    // Cache static scenery shadows. Moving actors use contact shadows, so
    // turning the camera does not draw a second copy of the whole city.
    this.renderer.shadowMap.enabled = !this.software
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.shadowMap.needsUpdate = true
    this.renderer.shadowMap.type = low ? T.BasicShadowMap : T.PCFSoftShadowMap
    this.scene.background = new T.Color('#bdebf7')
    this.weather = new Weather(this.scene, this.view.far)
    this.sun.layers.enable(1)
    const light = this.sun
    light.castShadow = true
    Object.assign(light.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 160 })
    light.shadow.mapSize.setScalar(low ? 768 : 1280)
    light.shadow.bias = -0.00036
    light.shadow.normalBias = 0.027
    this.scene.add(light, light.target)
    this.terrain = landscape(this.scene, low)
    this.buildings = architecture(this.scene, low)
    const c = canvas(64, 64),
      g = c.createRadialGradient(32, 32, 2, 32, 32, 32)
    g.addColorStop(0, '#16172bb0')
    g.addColorStop(0.58, '#16172b6a')
    g.addColorStop(1, '#16172b00')
    c.fillStyle = g
    c.fillRect(0, 0, 64, 64)
    this.shadows = new T.InstancedMesh(
      new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({ map: texture(c), transparent: true, depthWrite: false }),
      256,
    )
    this.shadows.frustumCulled = false
    this.sparks = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 768)
    this.sparks.frustumCulled = false
    this.scene.add(this.shadows, this.sparks, this.traffic.mesh, this.netTrail.mesh)
    this.resize()
    new ResizeObserver(() => this.resize()).observe(el)
  }
  resize() {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement
    if (!width || !height) return
    this.view.aspect = width / height
    // Preserve more peripheral vision on narrow portrait screens.
    this.view.fov = this.view.aspect < 1 ? Math.min(92, 58 / Math.sqrt(this.view.aspect)) : 58
    this.view.updateProjectionMatrix()
    const pixels = this.software ? 450_000 : this.low ? 950_000 : 1_650_000
    const ratio = Math.min(
      devicePixelRatio,
      this.software ? 0.82 : this.low ? 1.05 : 1.4,
      Math.sqrt(pixels / (width * height)),
    )
    this.renderer.setDrawingBufferSize(width, height, ratio * this.resolution.scale)
  }
  actor(b: Body, key: string, zombie: boolean) {
    const mesh = new T.Group()
    this.scene.add(mesh)
    const actor: Actor = { mesh, key }
    switch (b.kind) {
      case 'boss':
      case 'player':
      case 'npc':
        actor.update = person(mesh, b, zombie)
        break
      case 'tank':
        mesh.scale.set(b.w / 2.8, b.h / 2.2, b.d / 5.2)
        actor.aim = tank(mesh, b)
        break
      case 'car':
        actor.update = car(mesh, b)
        break
      case 'train':
        train(mesh, b)
        break
      case 'ball':
        actor.update = gravityField(mesh)
        break
      case 'block':
        partModel(parts[b.source]).mesh(mesh)
        break
      default:
        prop(mesh, b)
    }
    mesh.traverse((o) => {
      if (o instanceof T.Mesh) o.castShadow = false
    })
    this.actors.set(b.id, actor)
    return actor
  }
  remove(id: number, a: Actor) {
    this.scene.remove(a.mesh)
    a.mesh.traverse((m) => {
      if (m instanceof T.Mesh) m.geometry.dispose()
    })
    this.actors.delete(id)
  }
  trail(from: Point, to: Point, color: string, life: number) {
    const line = new T.Line(
      new T.BufferGeometry().setFromPoints([vec(from), vec(to)]),
      new T.LineBasicMaterial({ color, transparent: true }),
    )
    this.scene.add(line)
    this.trails.push({ line, life })
  }
  effect(e: Effect, player: Point) {
    if (e.sound === 'collapse') {
      const strength = (1 - dist(player, e) / 45) * (e.scale === 2 ? 0.32 : 0.19)
      this.shake = Math.max(this.shake, strength)
    }
    if (e.from) this.trail(e.from, e, e.type === 'grab' ? '#69ffff' : '#ffed9a', 0.095)
    const nuclear = e.type === 'blast' && e.scale === NUKE_BLAST
    const size = e.type === 'blast' ? Math.max(1, e.scale / 9) : 1
    if (nuclear) this.nuclear.blast(e)
    const fire = e.type === 'blast' || e.type === 'derail'
    if (fire)
      this.shake = Math.max(this.shake, 0.21 - Math.min(0.21, this.view.position.distanceTo(vec(e)) * 0.004))
    const count = nuclear ? 320 : fire ? 88 : e.type === 'debris' ? 15 : e.type === 'hit' ? 6 : 0
    const colors = fire
      ? ['#fff5a3', '#ff8a13', '#ed3b0c', '#413845']
      : e.type === 'debris'
        ? ['#c1b49e', '#ffe1aa', '#857a73']
        : ['#fffdb1', '#ff963b']
    for (let i = 0; i < count && this.effects.length < 760; i++) {
      const cloud = nuclear && i % 3 !== 0
      const smoke = cloud || (fire && i % 4 === 3)
      const rise = Math.random()
      const spread = cloud ? (i % 2 ? 18 : 4) : fire ? 17 * size : 8
      const v = new T.Vector3(Math.random() - 0.5, rise * 0.74, Math.random() - 0.5).multiplyScalar(spread)
      // A narrow rising column and a broader cap over the fireball.
      if (cloud) v.y = i % 2 ? 19 + rise * 4 : rise * 19
      this.effects.push({
        pos: vec(e),
        v,
        color: new T.Color(cloud ? (i % 4 ? '#594b48' : '#c3733a') : colors[i % colors.length]),
        size: (0.2 + Math.random()) * (fire ? 1.52 * size : e.type === 'debris' ? 0.43 : 0.09),
        life: cloud ? 2.8 : smoke ? 1.3 : fire ? 0.58 : 0.38,
        smoke,
      })
    }
  }
  particles(dt: number) {
    for (const t of this.trails) {
      t.life -= dt
      if (t.life <= 0) {
        this.scene.remove(t.line)
        t.line.geometry.dispose()
        ;(t.line.material as T.Material).dispose()
      }
    }
    this.trails = this.trails.filter((t) => t.life > 0)
    const o = new T.Object3D()
    this.effects = this.effects.filter((e, i) => {
      e.life -= dt
      e.pos.addScaledVector(e.v, dt)
      e.v.y -= dt * (e.smoke ? 3 : 16)
      o.position.copy(e.pos)
      o.rotation.set(i, e.life * 7, i * 2)
      // Keep the view readable even at the centre of a large blast.
      const size = Math.min(e.size, this.view.position.distanceTo(e.pos) * 0.16)
      o.scale.setScalar(Math.max(0, size * Math.min(1, e.life * 4)))
      o.updateMatrix()
      this.sparks.setMatrixAt(i, o.matrix)
      this.sparks.setColorAt(i, e.color)
      return e.life > 0
    })
    this.sparks.count = this.effects.length
    this.sparks.instanceMatrix.needsUpdate = true
    if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true
  }
  draw(dt: number, s: SceneState, p: Body, input: Input, now: number) {
    // Scale down only the 3D buffer under sustained load. HUD text stays native.
    const shadowMap = this.renderer.shadowMap
    if (this.resolution.update(dt)) this.resize()
    const { eye, front } = camera(s, p, input.yaw, input.pitch)
    const ride = s.bodies.get(p.ride)
    const target = isVehicle(ride) ? ride : p
    // In a tight corner keep enough framing distance to see the avatar.
    // Clip the extra space behind the safe eye, preserving the exact aim ray.
    const direction = vec(front)
    const depth = vec(target).sub(vec(eye)).dot(direction)
    const pullback = Math.max(0, (isVehicle(ride) ? ride.d * 1.25 : 2.15) - depth)
    this.view.position.copy(eye).addScaledVector(direction, -pullback)
    if (this.view.near !== 0.075 + pullback) {
      this.view.near = 0.075 + pullback
      this.view.updateProjectionMatrix()
    }
    aimView(this.view, input.yaw, input.pitch)
    const night = !!powerOn(s, p.id, 'night')
    const winter = !!powerOn(s, p.id, 'winter')
    this.weather.draw(this.scene, this.sun, this.view.position, night, winter, dt)
    this.scene.fog = underwater(s.earth, eye) ? this.waterFog : this.weather.fog
    this.powers.draw(this.scene, s, eye, dt, now)
    this.shake = Math.max(this.shake, this.volcanoes.draw(this.scene, s.earth, p.id))
    this.view.rotateZ((Math.random() - 0.5) * this.shake * 0.36)
    this.shake = Math.max(0, this.shake - dt * 0.9)
    const center = this.sun.target.position
    if (
      shadowMap.needsUpdate ||
      Math.abs(p.x - center.x) > 8 ||
      Math.abs(p.z - center.z) > 8 ||
      Math.abs(p.y - center.y) > 8
    ) {
      center.copy(p)
      this.sun.position.set(p.x + 52, p.y + 68, p.z - 29)
      shadowMap.needsUpdate = true
    }
    if (this.buildings(s, p)) shadowMap.needsUpdate = true
    if (this.terrain(s.earth, p, night, winter)) shadowMap.needsUpdate = true
    this.view.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(this.view.projectionMatrix, this.view.matrixWorldInverse),
    )
    this.nuclear.draw(dt, s.nuke, s.marshalNuke)
    this.clouds.draw(this.scene, s.clouds, eye, now, this.frustum, s.earth)
    this.netTrail.draw(s, eye, dt)
    this.traffic.mesh.count = 0
    let shadows = 0
    const o = new T.Object3D()
    for (const [id, actor] of this.actors) if (!s.bodies.has(id)) this.remove(id, actor)
    for (const b of s.bodies.values()) {
      if (b.kind === 'robot') continue // PowerModels draws the armor and both beams together.
      let a = this.actors.get(b.id)
      const zombie = night && b.kind === 'npc'
      const distance = dist(b, p)
      // Keep the fins and exhaust readable across the city without changing collision size.
      const rocketScale = isNetRocket(b) ? Math.max(1.3, distance * 0.037) : 1
      const radius = (Math.max(b.w, b.h, b.d) * 0.8 + 1) * rocketScale
      this.bounds.center.copy(b)
      this.bounds.radius = radius
      if (
        (b.kind !== 'ball' && distance > drawDistance(s, b)) ||
        (b !== p && !this.frustum.intersectsSphere(this.bounds)) ||
        (!zombie && this.traffic.add(b, distance, this.low))
      ) {
        if (a) a.mesh.visible = false
        continue
      }
      const key =
        (zombie ? 'zombie' : b.kind) +
        (b.kind === 'player'
          ? b.weapon + '/' + b.style
          : isVehicle(b)
            ? [b.tires, b.hp < 55, b.hp <= 0].join()
            : b.source)
      if (!a || a.key !== key) {
        if (a) this.remove(b.id, a)
        a = this.actor(b, key, zombie)
      }
      const g = a.mesh
      g.visible = !(b.ride && isVehicle(s.bodies.get(b.ride)))
      if (!g.visible) continue
      g.position.copy(b)
      if (isNetRocket(b)) g.scale.setScalar(rocketScale)
      if (b.kind === 'car') g.scale.y = b.h / CAR_HEIGHT
      const frozen = b.kind === 'player' && !!powerOn(s, b.id, 'freeze')
      const yaw = b.ladder ? -Math.PI / 2 : b === p && !frozen ? input.yaw : b.yaw
      g.rotation.set(
        b.kind === 'player' || b.kind === 'boss' ? 0 : b.pitch,
        b.kind === 'block' ? (parts[b.source].side * Math.PI) / 2 : -yaw,
        b.roll,
        'YXZ',
      )
      if (b === p && !frozen) b.pitch = input.pitch
      if (a.aim) {
        const driver = b.hp && [...s.bodies.values()].find((v) => v.ride === b.id)
        if (driver) a.aim(driver === p ? input.yaw : driver.yaw, driver === p ? input.pitch : driver.pitch)
        else a.aim(b.yaw, b.pitch)
      }
      const lasers = b.kind === 'player' && !b.held && !!powerOn(s, b.id, 'eyes')
      a.update?.(dt, b, s.earth, night, frozen, lasers)
      if (b.grind && distance < 60 && this.effects.length < 760) {
        const scatter = () => Math.random() * 3 - 1.5
        this.effects.push({
          pos: new T.Vector3(b.x, b.y - b.h / 2 + 0.05, b.z),
          v: new T.Vector3(scatter() - b.vx * 0.1, 1 + Math.random() * 2, scatter() - b.vz * 0.1),
          color: new T.Color(Math.random() < 0.5 ? '#ff931d' : '#fff2a3'),
          size: 0.065,
          life: 0.18,
          smoke: false,
        })
      }
      if (b.held) {
        const other = s.bodies.get(b.held)
        if (other)
          this.trail(
            { x: b.x + 0.36 * Math.cos(yaw), y: b.y + 0.46, z: b.z + 0.36 * Math.sin(yaw) },
            other,
            '#69ffff',
            dt + 0.001,
          )
      }
      if (b.kind === 'rocket' && !isNetRocket(b))
        this.trail(b, { x: b.x - b.vx * 0.09, y: b.y - b.vy * 0.09, z: b.z - b.vz * 0.09 }, '#ff8a23', 0.15)
      if (shadows >= 256 || distance > 100) continue
      const y = b.grounded ? b.y - b.h / 2 : surface(b.x, b.z, s.earth, b.y)
      o.position.set(b.x, y + 0.024, b.z)
      o.rotation.y = -b.yaw
      o.scale.set(b.w * 1.47 + 0.28, 1, b.d * 1.27 + 0.27)
      o.updateMatrix()
      this.shadows.setMatrixAt(shadows++, o.matrix)
    }
    this.traffic.finish()
    this.shadows.count = shadows
    this.shadows.instanceMatrix.needsUpdate = true
    this.particles(dt)
    // Decorative geometry (awnings, foliage) has no collision shape. Draw the
    // local subject last so neither that geometry nor the cutaway can hide it.
    const subject = this.actors.get(target.id)?.mesh
    if (subject) subject.traverse((o) => o.layers.set(1))
    this.renderer.render(this.scene, this.view)
    if (subject) {
      const background = this.scene.background
      const near = this.view.near
      this.scene.background = null
      this.scene.matrixWorldAutoUpdate = false
      this.renderer.autoClear = false
      this.renderer.clearDepth()
      this.view.layers.set(1)
      if (pullback) {
        this.view.near = 0.075
        this.view.updateProjectionMatrix()
      }
      this.renderer.render(this.scene, this.view)
      this.view.layers.set(0)
      if (pullback) {
        this.view.near = near
        this.view.updateProjectionMatrix()
      }
      this.renderer.autoClear = true
      this.scene.matrixWorldAutoUpdate = true
      this.scene.background = background
      subject.traverse((o) => o.layers.set(0))
    }
  }
}
