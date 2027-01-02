import { districts, districtStyle } from '../src/render/districts.ts'
import { crossing } from '../src/render/bridges.ts'
import { forward } from '../src/shared/math.ts'
import { pools, river } from '../src/render/river.ts'
import { bridges, mapDepth, mapWidth, riverCenter } from '../src/shared/city.ts'
import { tunnelGeometry } from '../src/render/tunnels.ts'
import { Earth, waterLevel } from '../src/shared/earth.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DirectionalLight,
  Matrix4,
  Frustum,
  Group,
  Mesh,
  PerspectiveCamera,
  Points,
  PlaneGeometry,
  Scene,
  InstancedMesh,
  Raycaster,
  Vector3,
  type Object3D,
} from 'three'
import { NetTrail } from '../src/render/netTrail.ts'
import { aimView, World } from '../src/render/world.ts'
import { PowerModels } from '../src/render/powerups.ts'
import { VolcanoModels } from '../src/render/volcano.ts'
import { erupt } from '../src/shared/eruption.ts'
import { Weather } from '../src/render/weather.ts'
import { person } from '../src/render/people.ts'
import { Clouds } from '../src/render/clouds.ts'
import { Resolution } from '../src/render/resolution.ts'
import { architecture, partModel } from '../src/render/architecture.ts'
import { railPose, railOffset } from '../src/shared/railway.ts'
import { sectionLength } from '../src/shared/transit.ts'
import { distantTile, rail, scenery } from '../src/render/landscape.ts'
import { drawDistance } from '../src/render/traffic.ts'
import { gravityField } from '../src/render/gravity.ts'
import { Simulation } from '../src/shared/simulation.ts'
import { decode, Encoder } from '../src/shared/wire.ts'
import { body, idle, NET_ROCKET } from '../src/shared/state.ts'
import {
  buildingParts,
  buildings,
  ladders,
  parts,
  risingBox,
  terrainBottom,
  ground,
} from '../src/shared/map.ts'

test('simultaneous impacts have separate translucent billows and a limited screen tint', () => {
  const scene = new Scene()
  const veil = { hidden: true, style: { opacity: '' } }
  const clouds = new Clouds(veil)
  const cloud = { building: 0, x: 0, y: 0, z: 0, radius: 6, height: 7, start: 1000 }
  const eye = { x: 0, y: 2, z: 0 }
  clouds.draw(scene, [cloud, { ...cloud, x: 8 }], eye, 4000)
  assert.deepEqual(
    scene.children.map((m) => m.position.x),
    [0, 8],
  )
  for (const mesh of scene.children) {
    assert.ok(mesh instanceof InstancedMesh)
    assert.ok(mesh.material.transparent && !mesh.material.depthWrite)
    assert.ok(mesh.material.opacity > 0 && mesh.material.opacity < 0.3)
  }
  assert.ok(!veil.hidden && Number(veil.style.opacity) > 0 && Number(veil.style.opacity) < 0.4)
  clouds.draw(scene, [], eye, 13000)
  assert.ok(veil.hidden)
  assert.equal(scene.children.length, 0)
})

test('resolution responds to sustained load, ignores isolated stalls and recovers gradually', () => {
  const resolution = new Resolution()
  resolution.update(0.08)
  for (let i = 0; i < 60; i++) resolution.update(1 / 60)
  assert.equal(resolution.scale, 1)
  for (let i = 0; i < 48; i++) resolution.update(i % 2 ? 0.05 : 1 / 60)
  assert.ok(resolution.scale < 1)
  for (let i = 0; i < 100; i++) resolution.update(0.06)
  assert.equal(resolution.scale, 0.625)
  for (let i = 0; i < 180; i++) resolution.update(1 / 60)
  assert.equal(resolution.scale, 0.625)
  for (let i = 0; i < 720; i++) resolution.update(1 / 60)
  assert.equal(resolution.scale, 1)
})

test('distant buildings and palms use at most half as many triangles as nearby ones', () => {
  for (const kind of ['wall', 'roof', 'palm']) {
    const part = parts.find((p) => p.kind === kind)!
    const full = partModel(part)
    const simple = partModel(part, true)
    assert.ok(simple.index.length > 0 && simple.index.length * 2 <= full.index.length, kind)
  }
})

test('near and distant foundations reach the tunnel floor even when joining after destruction', (t) => {
  // Only the motel sign needs a canvas to construct the city meshes.
  const context = { canvas: {}, fillRect() {}, fillText() {} }
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => context }) } })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document')
  })
  const scene = new Scene()
  const draw = architecture(scene, false)
  const b = buildings[0]
  const x = b.x + b.w / 2
  const eye = new Vector3(x + 2, terrainBottom + 0.1, b.z)
  const ray = new Raycaster(eye, new Vector3(-1, 0, 0), 0, 5)
  const state = {
    bodies: new Map(),
    removed: new Map(buildingParts[0].map((p) => [p.id, 1])),
    rising: new Map(),
    earth: new Earth(),
  }
  state.earth.dig({ x, y: terrainBottom, z: b.z }, 6)
  function distance(offset: number) {
    draw(state, { x: eye.x, y: eye.y, z: eye.z - offset })
    scene.updateMatrixWorld()
    const visible: Object3D[] = []
    scene.traverseVisible((object) => visible.push(object))
    return ray.intersectObjects(visible, false)[0]?.distance
  }
  assert.equal(distance(0), undefined)
  state.rising.set(0, risingBox(0, ladders[0].top - 1))
  for (const offset of [0, 150]) assert.equal(distance(offset), 2)
  state.rising.clear()
  state.removed.clear()
  for (const offset of [0, 150]) assert.equal(distance(offset), 2)
})

test('tunnel faces point into the opening and shared walls disappear', () => {
  const earth = new Earth()
  for (const x of [1, 3, 5]) earth.dig({ x, y: -12, z: 41 }, 3)
  const mesh = new Mesh(tunnelGeometry(earth, earth.columns.keys()))
  const eye = new Vector3(1, -12, 41)
  const hit = (direction: Vector3) => new Raycaster(eye, direction).intersectObject(mesh)[0].distance
  assert.equal(hit(new Vector3(0, 1, 0)), 3)
  assert.equal(hit(new Vector3(0, -1, 0)), 3)
  assert.equal(hit(new Vector3(1, 0, 0)), 7)
  // A covered passage retains its clearance until the countdown ends.
  mesh.morphTargetInfluences![0] = 0.5
  assert.equal(hit(new Vector3(0, 1, 0)), 3)
  assert.equal(hit(new Vector3(0, -1, 0)), 3)
  // Opening the roof lets the same floor rise in sync with the server.
  earth.dig({ x: 1, y: -5, z: 41 }, 6)
  earth.lift = 0.5
  const shaft = new Mesh(tunnelGeometry(earth, earth.columns.keys()))
  shaft.morphTargetInfluences![0] = earth.lift
  const above = new Raycaster(new Vector3(1, -6, 41), new Vector3(0, -1, 0))
  assert.equal(above.intersectObject(shaft)[0].distance, 1.5)
  assert.equal(ground(1, 41, earth), -7.5)
  const across = new Raycaster(new Vector3(7, -12, 41), new Vector3(-1, 0, 0))
  assert.equal(across.intersectObject(shaft)[0].point.x, 4)
})

test('only cuts reaching the surface destroy bushes, and Earth Rise restores them', () => {
  const scene = new Scene()
  const { updateBushes } = scenery(scene)
  const bushes = scene.children.find((m) => m instanceof InstancedMesh)!
  const original = bushes.instanceMatrix.array.slice()
  const count = bushes.count
  const x = original[12],
    z = original[14]
  const earth = new Earth()
  assert.ok(earth.dig({ x, y: -10, z }, 4))
  updateBushes(earth)
  assert.equal(bushes.count, count)
  assert.ok(earth.dig({ x, y: 0, z }, 8))
  updateBushes(earth)
  assert.ok(bushes.count > 0 && bushes.count < count)
  for (let i = 0; i < bushes.count; i++) {
    const poses = bushes.instanceMatrix.array
    assert.equal(ground(poses[i * 16 + 12], poses[i * 16 + 14], earth), 0)
  }
  updateBushes(new Earth())
  assert.equal(bushes.count, count)
  assert.deepEqual(bushes.instanceMatrix.array, original)
})

test('distant terrain keeps all edge vertices and covers the whole tile with fewer triangles', () => {
  const stride = 257,
    first = 32 * stride + 32
  const indices = distantTile(first, stride).array
  assert.ok(indices.length < (32 * 32 * 6) / 4)
  const used = new Set(indices)
  for (let i = 0; i <= 32; i++) {
    for (const edge of [i, i + 32 * stride, i * stride, i * stride + 32]) assert.ok(used.has(first + edge))
  }
  const point = (i: number) => [(i - first) % stride, Math.floor((i - first) / stride)]
  let area = 0
  for (let i = 0; i < indices.length; i += 3) {
    const [x, z] = point(indices[i]),
      [bx, bz] = point(indices[i + 1]),
      [cx, cz] = point(indices[i + 2])
    const triangle = ((bz - z) * (cx - x) - (bx - x) * (cz - z)) / 2
    assert.ok(triangle > 0)
    area += triangle
  }
  assert.equal(area, 32 * 32)
})

test('players, their occupied vehicles and drones draw out to 190 meters', () => {
  const player = body(1, 'player', 0, 1, 0, 1, 2, 1)
  const car = body(2, 'car', 0, 1, 0, 2, 1.48, 4.45)
  const drone = body(3, 'drone', 0, 1, 0, 1, 1, 1)
  const s = { bodies: new Map([[player.id, player]]), removed: new Map<number, number>(), earth: new Earth() }
  assert.equal(drawDistance(s, car), 95)
  player.ride = car.id
  car.owner = player.id
  for (const b of [player, car, drone]) assert.equal(drawDistance(s, b), 190)
})

test('the net rocket stays visible beyond 95 m and leaves a fading path around turns', () => {
  const rocket = body(1, 'rocket', 0, 3, -120, 0.32, 0.32, 0.32, NET_ROCKET)
  const s = { bodies: new Map([[rocket.id, rocket]]), removed: new Map<number, number>(), earth: new Earth() }
  assert.ok(drawDistance(s, rocket) > 190)
  const trail = new NetTrail()
  const eye = new Vector3()
  trail.draw(s, eye, 0.05)
  rocket.y += 3
  trail.draw(s, eye, 0.05)
  rocket.x += 4
  trail.draw(s, eye, 0.05)
  assert.equal(trail.mesh.count, 2)
  const matrices = trail.mesh.instanceMatrix.array
  assert.deepEqual(Array.from(matrices.slice(12, 15)), [0, 4.5, -120])
  assert.deepEqual(Array.from(matrices.slice(28, 31)), [2, 6, -120])
  s.bodies.clear()
  trail.draw(s, eye, 0.6)
  assert.equal(trail.mesh.count, 0)
})

test('an expired gravity ball sheds its shell, falls to the street and clears the debris', () => {
  const scene = new Scene()
  const clouds = new Clouds({ hidden: true, style: { opacity: '' } })
  const earth = new Earth()
  const breakup = { y: 9, w: 4, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0 }
  const cloud = { building: 9999, x: -424, y: 7, z: -154, radius: 3, height: 5, start: 1000, breakup }
  const eye = { x: -424, y: 2, z: -144 }
  const draw = (ms: number) => clouds.draw(scene, [cloud], eye, cloud.start + ms, undefined, earth)
  draw(0)
  const debris = scene.children.find((m) => m instanceof InstancedMesh && !m.material.transparent)
  assert.ok(debris instanceof InstancedMesh && debris.count > 1)
  const matrix = new Matrix4()
  const position = (i: number) => {
    debris.getMatrixAt(i, matrix)
    return new Vector3().setFromMatrixPosition(matrix)
  }
  const start = position(0)
  const center = new Vector3(cloud.x, breakup.y, cloud.z)
  assert.ok(start.distanceTo(center) < breakup.w / 2)
  draw(800)
  assert.ok(position(0).y < start.y)
  const scattered = Array.from({ length: debris.count }, (_, i) => position(i))
  assert.ok(scattered.some((p) => Math.hypot(p.x - cloud.x, p.z - cloud.z) > breakup.w / 2))
  draw(2200)
  const landed = position(0)
  debris.geometry.computeBoundingBox()
  const box = debris.geometry.boundingBox!.clone().applyMatrix4(matrix)
  assert.ok(Math.abs(box.min.y - ground(landed.x, landed.z, earth)) < 0.001)
  draw(5000)
  assert.equal(debris.count, 0)
  clouds.draw(scene, [], eye, 13000, undefined, earth)
  assert.equal(scene.children.length, 0)
})

test('a gravity ball replaces collected actors with one mesh regardless of load', async (t) => {
  Object.assign(globalThis, {
    location: { href: 'http://localhost/' },
    localStorage: { getItem: () => null },
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'location')
    Reflect.deleteProperty(globalThis, 'localStorage')
  })
  const { Connection } = await import('../src/client/connection.ts')
  const client = new Connection()
  const sim = new Simulation(1000)
  sim.bodies.clear()
  const encoder = new Encoder()
  const car = sim.create('car', 0, 1, 0, 2, 1.48, 4.45)
  decode(client.target, encoder.snapshot(sim, true))
  client.frame(0.016, idle())
  assert.ok(client.scene.bodies.has(car.id))

  const ball = sim.create('ball', 0, 3, 0, 4, 4, 4)
  car.holder = ball.id
  ball.pieces = [car.id]
  ball.holder = 10000
  const group = new Group()
  const update = gravityField(group)
  const visible = () => group.children.filter((child) => child.visible)
  function frame() {
    decode(client.target, encoder.snapshot(sim, false))
    client.frame(0.016, idle())
    update(0, client.scene.bodies.get(ball.id)!)
  }
  frame()
  const held = visible()
  assert.ok(held.length > 1)
  for (let i = 1; i < 1000; i++) {
    const pad = sim.create('pad', 0, 1, 0, 1, 1, 1)
    pad.holder = ball.id
    ball.pieces.push(pad.id)
  }
  ball.w = ball.h = ball.d = 26
  frame()
  assert.deepEqual([...client.scene.bodies.keys()], [ball.id])
  assert.equal(client.target.bodies.size, 1)
  assert.equal(client.scene.bodies.get(ball.id)?.pieceCount, 1000)
  ball.holder = 0
  frame()
  assert.equal(group.scale.x, 13)
  const [surface] = visible()
  assert.equal(visible().length, 1)
  assert.ok(surface instanceof Mesh && held.includes(surface))
  assert.ok(surface.geometry.getAttribute('color'))
  assert.ok(surface.geometry.index.count / 3 < 2000)
})

test('offscreen collapse dust skips rendering and resumes when the camera turns back', () => {
  const scene = new Scene()
  const clouds = new Clouds({ hidden: true, style: { opacity: '' } })
  const eye = { x: 0, y: 2, z: 0 }
  const cloud = { building: 1, x: 0, y: 0, z: -30, radius: 6, height: 7, start: 1000 }
  const frustum = new Frustum()
  frustum.planes[0].setComponents(0, 0, 1, 0)
  clouds.draw(scene, [cloud], eye, 1500, frustum)
  assert.equal(scene.children.length, 0)
  frustum.planes[0].negate()
  clouds.draw(scene, [cloud], eye, 2000, frustum)
  const dust = scene.children[0]
  assert.ok(dust.visible)
  frustum.planes[0].negate()
  clouds.draw(scene, [cloud], eye, 2500, frustum)
  assert.ok(!dust.visible)
  frustum.planes[0].negate()
  clouds.draw(scene, [cloud], eye, 3000, frustum)
  assert.ok(dust.visible)
})

test('night eyes, snow, and daylight restore independently when powers overlap', () => {
  const scene = new Scene()
  const sun = new DirectionalLight('#fff0d9', 2.34)
  const weather = new Weather(scene, 1000)
  const day = [sun.intensity, sun.color.getHex(), weather.ambient.intensity, weather.fog.density]
  const npc = body(1, 'npc', 0, 1, 0, 0.68, 1.74, 0.68)
  const actor = new Group()
  const draw = person(actor, npc)
  weather.draw(scene, sun, npc, true, true, 0.03)
  draw(0.03, npc, new Earth(), true)
  const eyes = actor.children[1].children.at(-1)!
  assert.ok(eyes.visible && weather.snow?.visible)
  assert.ok(sun.intensity < day[0])
  weather.draw(scene, sun, npc, false, true, 0.03)
  draw(0.03, npc, new Earth(), false)
  assert.ok(!eyes.visible && weather.snow?.visible)
  weather.draw(scene, sun, npc, false, false, 0.03)
  assert.ok(!weather.snow?.visible)
  assert.deepEqual([sun.intensity, sun.color.getHex(), weather.ambient.intensity, weather.fog.density], day)
})

test('Nightmare pedestrians reach out with both arms and have a hunched torso', () => {
  const npc = body(1, 'npc', 0, 1, 0, 0.68, 1.74, 0.68)
  npc.aggressor = 2
  const actor = new Group()
  person(actor, npc, true)(0.03, npc, new Earth(), true)
  assert.ok(actor.children[0].rotation.x < 0)
  assert.ok(actor.children[2].rotation.x > 1 && actor.children[4].rotation.x > 1)
  assert.ok(actor.children[1].children.at(-1)!.visible)
})

test('both robot eyes converge on the replicated impact even when facing sideways', () => {
  const scene = new Scene()
  const models = new PowerModels()
  const s = new Simulation(1000)
  const aim = { x: 12, y: 1, z: 5 }
  const b = s.create('robot', -14, 23.3, 5, 13.2, 42.6, 11.4)
  b.yaw = Math.PI / 2
  const robot = { id: b.id, aim }
  s.powers.push({ kind: 'robot', owner: 1, target: 2, until: 0, robot })
  models.draw(scene, s, aim, 0.03, s.now)
  scene.updateMatrixWorld()
  const beams = scene.children[0].children.filter((b) => b instanceof Group)
  assert.equal(scene.children[0].scale.y, 3)
  assert.equal(beams.length, 2)
  for (const beam of beams) assert.ok(beam.localToWorld(new Vector3(0, 1, 0)).distanceTo(aim) < 0.001)
  s.powers = []
  models.draw(scene, s, aim, 0.03, s.now)
  assert.ok(!scene.children[0].visible)
})

test('Volcano renders the shared slope, hides cooled lava and releases the model at reset', () => {
  const scene = new Scene()
  const models = new VolcanoModels()
  const s = new Simulation(1000)
  const target = s.bodies.get(s.join('Rival'))!
  erupt(s, { kind: 'volcano', target: target.id, owner: 0, until: s.now + 60_000 }, target)
  const earth = s.earth
  assert.ok(models.draw(scene, earth, target.id) > 0)
  const root = scene.children[0]
  assert.ok(!root.visible)
  earth.now = s.now + 12_000
  assert.equal(models.draw(scene, earth, target.id), 0)
  const [cone, streams, vent, spray] = root.children
  assert.ok(spray instanceof InstancedMesh)
  assert.ok(root.visible && streams.visible && vent.visible && spray.count)
  scene.updateMatrixWorld()
  const x = target.x + 15
  const ray = new Raycaster(new Vector3(x, 100, target.z), new Vector3(0, -1, 0))
  assert.ok(Math.abs(ray.intersectObject(cone)[0].point.y - ground(x, target.z, earth)) < 0.5)
  earth.now = s.now + 60_000
  models.draw(scene, earth, target.id)
  assert.ok(cone.visible && !streams.visible && !vent.visible && !spray.count)
  earth.volcanoes = []
  models.draw(scene, earth, target.id)
  assert.equal(scene.children.length, 0)
})

test('collapse shake falls off with player distance and concurrent panels cannot stack it', () => {
  const world: World = Object.create(World.prototype)
  world.effects = []
  world.shake = 0
  const player = { x: 0, y: 1, z: 0 }
  const collapse = { ...player, type: 'debris', sound: 'collapse', scale: 1 } as const
  world.effect({ ...collapse, z: 60 }, player)
  assert.equal(world.shake, 0)
  world.effect({ ...collapse, z: 25 }, player)
  const middle = world.shake
  world.effect(collapse, player)
  assert.ok(middle > 0 && middle < world.shake)
  const close = world.shake
  world.effect(collapse, player)
  assert.equal(world.shake, close)
  world.effect({ ...collapse, scale: 2 }, player)
  assert.ok(world.shake > close)
})

test('laser eyes light up on the player and project two parallel map-length beams until release', () => {
  const scene = new Scene()
  const models = new PowerModels()
  const s = new Simulation(1000)
  const p = s.bodies.get(s.join('Shooter'))!
  const actor = new Group()
  const draw = person(actor, p)
  draw(0.03, p, new Earth(), false, false, true)
  assert.ok(actor.children[1].children.at(-1)!.visible)
  assert.ok(!actor.children[6].visible)
  const beam = { direction: { x: 0, y: 0, z: -1 }, until: 1200 }
  s.powers.push({ kind: 'eyes', owner: p.id, target: p.id, until: 31000, beam })
  models.draw(scene, s, p, 0.03, s.now)
  assert.equal(scene.children.length, 2)
  for (const [i, laser] of scene.children.entries()) {
    assert.ok(Math.abs(laser.position.x - p.x - (i ? 0.086 : -0.086)) < 0.001)
    assert.ok(Math.abs(laser.position.y - p.y - 0.73) < 0.001)
    const end = laser.localToWorld(new Vector3(0, 1, 0))
    assert.ok(end.z < p.z - 760)
  }
  models.draw(scene, s, p, 0.03, beam.until)
  assert.ok(scene.children.every((m) => !m.visible))
  draw(0.03, p, new Earth())
  assert.ok(!actor.children[1].children.at(-1)!.visible)
  assert.ok(actor.children[6].visible)
})

test('the capture net hides the weapon through the fall and countdown, then releases the avatar', () => {
  const p = body(1, 'player', 0, 10, 0, 0.72, 1.88, 0.72)
  const actor = new Group()
  const draw = person(actor, p)
  const weapon = actor.children[6]
  p.netUntil = 0
  draw(0.03, p, new Earth())
  const net = actor.children.at(-1)!
  assert.ok(net instanceof Mesh && net.visible && !weapon.visible)
  p.netUntil = 11000
  draw(0.03, p, new Earth())
  assert.ok(net.visible && !weapon.visible)
  p.netUntil = undefined
  draw(0.03, p, new Earth())
  assert.ok(!net.visible && weapon.visible)
})

test('a broken track section hides both rails and preserves its neighbours until repair', () => {
  const scene = new Scene()
  const update = rail(scene)
  const s = new Simulation(1000)
  const distance = sectionLength * 1.5
  function visible(d: number, side: number) {
    const p = railPose(d)
    const ray = new Raycaster(new Vector3(p.x, 2, p.z + side * railOffset), new Vector3(0, -1, 0))
    return ray.intersectObjects(scene.children).length > 0
  }
  assert.ok(visible(distance, 1))
  s.explode(railPose(distance), 1, 0)
  update(s.earth.transit)
  for (const side of [-1, 1]) {
    assert.ok(!visible(distance, side))
    assert.ok(visible(distance - sectionLength, side))
    assert.ok(visible(distance + sectionLength, side))
  }
  s.now += 60000
  s.restore()
  update(s.earth.transit)
  assert.ok(visible(distance, -1))
})

test('excavation triangles follow continuous ground and roof heights between samples', () => {
  const earth = new Earth()
  earth.dig({ x: 1, y: 0, z: 41 }, 8)
  earth.dig({ x: 1, y: -18, z: 41 }, 5)
  const mesh = new Mesh(tunnelGeometry(earth, earth.columns.keys()))
  const floor = (x: number) => ground(x, 41, earth)
  assert.ok(floor(1.25) < floor(1.75) && floor(1.75) < floor(2.25))
  assert.ok(Math.abs(floor(2 - 1e-5) - floor(2 + 1e-5)) < 1e-4)
  for (const x of [1.25, 1.9, 2.05, 3.2]) {
    const z = 41.3
    function height(y: number, direction: number) {
      const ray = new Raycaster(new Vector3(x, y, z), new Vector3(0, direction, 0))
      return ray.intersectObject(mesh)[0].point.y
    }
    assert.ok(Math.abs(height(1, -1) - ground(x, z, earth)) < 1e-5)
    const below = earth.passage(x, z, -18)!
    assert.ok(Math.abs(height(-18, -1) - below.floor) < 1e-5)
    assert.ok(Math.abs(height(-18, 1) - below.ceiling) < 1e-5)
  }
})

test('a pool surface follows rising water inside a tunnel without rebuilding the terrain', () => {
  const earth = new Earth()
  const x = -389,
    z = Math.floor(riverCenter(x) / 2) * 2 + 1
  for (let i = 0; i <= 32; i += 2) earth.dig({ x, y: -10, z: z + i }, 3)
  earth.dig({ x, y: -6, z }, 6)
  const { geometry, update } = pools(earth)
  const mesh = new Mesh(geometry)
  const ray = new Raycaster(new Vector3(x, -7, z + 32), new Vector3(0, -1, 0))
  const hit = () => ray.intersectObject(mesh)[0].point.y
  const start = hit()
  earth.now += 3700
  update()
  assert.ok(hit() > start && hit() < -7)
  assert.ok(Math.abs(hit() - waterLevel(earth, x, z + 32, -10)) < 1e-5)
})

test('the river and rising pools share a translucent surface that leaves underwater objects visible', () => {
  const scene = new Scene()
  const terrain = new PlaneGeometry(mapWidth, mapDepth, mapWidth / 2, mapDepth / 2)
  terrain.rotateX(-Math.PI / 2)
  const draw = river(scene, terrain)
  const earth = new Earth()
  const x = -389
  earth.dig({ x, y: -6, z: riverCenter(x) }, 6)
  draw(earth, true, false, false)
  const water = scene.children.filter((o) => o instanceof Mesh && o.geometry.hasAttribute('waterDepth'))
  assert.equal(water.length, 2)
  for (const surface of water) {
    assert.ok(surface instanceof Mesh && surface.visible)
    const { transparent, opacity, depthWrite } = surface.material
    assert.ok(transparent && opacity > 0 && opacity < 1 && !depthWrite)
  }
})

test('aim remains level at either vertical limit for every heading', () => {
  const view = new PerspectiveCamera()
  for (const yaw of [0, 1.2, -2.84, Math.PI]) {
    const right = new Vector3().copy(forward(yaw + Math.PI / 2))
    for (const sign of [-1, 1])
      for (const margin of [0.001, 1e-12, 0]) {
        const pitch = sign * (Math.PI / 2 - margin)
        aimView(view, yaw, pitch)
        assert.ok(new Vector3(1, 0, 0).applyQuaternion(view.quaternion).distanceTo(right) < 1e-8)
        assert.ok(view.getWorldDirection(new Vector3()).distanceTo(forward(yaw, pitch)) < 1e-8)
      }
  }
})

test('road and rail decks split, tumble, hit the riverbed and clear before repair', () => {
  for (const b of [bridges[0], bridges[3]]) {
    const sim = new Simulation(1000)
    const encoder = new Encoder()
    const client = { bodies: new Map(), removed: new Map(), earth: new Earth() }
    const scene = new Scene()
    const draw = crossing(scene, b)
    const deck = scene.children[0]
    decode(client, encoder.snapshot(sim, true))
    const count = scene.children.length
    sim.explode({ x: b.x, y: b.rail ? 7 : 11, z: b.z }, 2, 0)
    decode(client, JSON.parse(JSON.stringify(encoder.snapshot(sim, false))))
    const earth = client.earth
    draw(earth)
    assert.ok(!deck.visible && ground(b.x, b.z, earth) < -4)
    const pieces = scene.children.slice(count).filter((m) => m instanceof Mesh)
    const spray = scene.children.find((m) => m instanceof Points)!
    assert.ok(pieces.length > 10)
    const initial = pieces.map((p) => p.position.clone())
    earth.now += 800
    draw(earth)
    assert.ok(spray.visible && spray.geometry.drawRange.count > 0)
    assert.ok(pieces.some((p, i) => p.position.y < initial[i].y - 1 && p.quaternion.w < 0.9999))
    assert.ok(pieces.some((p, i) => p.position.y > initial[i].y - 1))
    earth.now += 2700
    draw(earth)
    assert.ok(pieces.some((p) => p.position.y < -3))
    assert.ok(pieces.every((p) => p.position.y > -7 && p.position.y < 5))
    earth.now += 2000
    draw(earth)
    assert.equal(scene.children.length, count)
    assert.ok(!deck.visible)
    sim.now += 60_000
    sim.restore()
    decode(client, encoder.snapshot(sim, false))
    draw(client.earth)
    assert.ok(deck.visible)
  }
})

test('the four map areas have distinct nearby and distant building models and street trees', () => {
  assert.equal(districts.length, 4)
  for (const kind of ['wall', 'palm']) {
    const samples = districts.map((theme) =>
      parts.find((p) => p.kind === kind && !p.curve && districtStyle(buildings[p.building] ?? p) === theme)!,
    )
    for (const distant of [true, false]) {
      const models = samples.map((p) => partModel(p, distant))
      assert.equal(new Set(models.map((m) => m.rgb.join())).size, 4)
      assert.ok(new Set(models.map((m) => m.xyz.join())).size >= 3)
    }
  }
})
