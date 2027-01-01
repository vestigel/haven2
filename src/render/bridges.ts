import { Body, Box, Heightfield, Quaternion, Vec3, World } from 'cannon-es'
import * as T from 'three'
import { bridges, riverLevel } from '../shared/city.ts'
import { terrainHeight, type Earth } from '../shared/earth.ts'
import { clamp, random, type Point } from '../shared/math.ts'
import { railHeight, railOffset } from '../shared/railway.ts'
import { BUILDING_RESET } from '../shared/state.ts'
import { Model, paint } from './shapes.ts'

type Bridge = (typeof bridges)[number]
type Piece = (x: number, y: number, z: number, w: number, h: number, d: number, pitch?: number) => Model

// Batch the intact crossing into one draw call. On failure rebuild the same
// joints as individual slabs, arch ribs with hangers, and overhead ties.
function structure({ x, z, w, d, rail }: Bridge, piece: Piece, falling = false) {
  const steel = rail ? '#24505c' : '#ce4935'
  const rise = rail ? 7 : 11
  const arch = (j: number) => 0.14 + rise * (1 - (j / 22) ** 2)
  const joints = [-d / 2, -18, -10, -4, 4, 10, 18, d / 2]
  for (let i = 1; i < joints.length; i++) {
    const start = joints[i - 1],
      end = joints[i]
    const length = end - start,
      mid = z + (start + end) / 2
    const slab = (side: number) => {
      const cx = x + (side * w) / 4,
        width = side ? w / 2 : w
      const m = piece(cx, -0.36, mid, width, 0.75, length)
      m.box('#545e67', cx, -0.36, mid, width, 0.75, length)
      m.box(rail ? '#71685b' : '#505661', cx, 0.023, mid, width, 0.02, length)
      return m
    }
    const track = rail ? slab(0) : undefined
    // Intact track is already rendered by the repairable rail mesh.
    if (track && falling) {
      for (let j = start; j < end; j++) track.box('#634536', x, 0.055, z + j + 0.5, 3.68, 0.14, 0.26)
      for (const side of [-1, 1])
        track.box('#a8afb5', x + side * railOffset, 0.17, mid, 0.17, railHeight - 0.06, length)
    }
    for (const side of [-1, 1]) {
      const u = x + side * (w / 2 - 0.25)
      const deck = track ?? slab(side)
      deck.box('#273e50', u, -0.48, mid, 0.56, 0.96, length)
      deck.box('#ffd58a', u, 0.98, mid, 0.22, 0.18, length)
      deck.box(steel, u, 0.52, mid, 0.22, 0.12, length)
      for (let j = start; j < end; j += 2) deck.box(steel, u, 0.5, z + j, 0.14, 1.1, 0.14)
      if (!rail) {
        deck.box('#d9c8b5', x + side * 9.7, 0.057, mid, 3.4, 0.08, length)
        deck.box('#ffc23a', x + side * 0.22, 0.042, mid, 0.16, 0.015, length)
        deck.box('#fff4d4', x + side * 5, 0.042, mid, 0.13, 0.015, length)
      }
      const a = Math.max(-22, start),
        b = Math.min(22, end)
      const height = arch(b) - arch(a)
      const rib = piece(
        u,
        (arch(a) + arch(b)) / 2,
        z + (a + b) / 2,
        0.58,
        0.68,
        Math.hypot(b - a, height),
        -Math.atan2(height, b - a),
      )
      for (let j = a; j < b; j += 2) {
        const h = arch(j),
          delta = arch(j + 2) - h
        rib.box(
          steel,
          u,
          h + delta / 2,
          z + j + 1,
          0.58,
          0.68,
          Math.hypot(2, delta) + 0.12,
          -Math.atan2(delta, 2),
        )
        if (j % 4 === 0) rib.box('#354655', u, h / 2, z + j, 0.12, h, 0.12)
      }
    }
  }
  for (const j of [-8, 0, 8]) {
    const y = arch(j) - 0.14
    const tie = piece(x, y, z + j, w - 0.9, 0.35, 0.46)
    tie.box(steel, x, y, z + j, w - 0.36, 0.35, 0.46)
    tie.box('#fff3b9', x, y - 0.19, z + j, rail ? 2 : 4, 0.07, 0.22)
  }
}

// Gameplay removes support and derails trains on the server. Simulate the
// short-lived wreckage locally at fixed steps, independent of the frame rate.
function collapse(
  scene: T.Scene,
  bridge: Bridge,
  earth: Earth,
  impact: Pick<Point, 'x' | 'z'>,
  start: number,
) {
  const world = new World({ gravity: new Vec3(0, -9.81, 0), allowSleep: true })
  const { x, z } = bridge
  const heights = Array.from({ length: 27 }, (_, i) =>
    Array.from({ length: 37 }, (_, j) => terrainHeight(x - 26 + 2 * i, z + 36 - 2 * j, earth)),
  )
  const bed = new Body({
    shape: new Heightfield(heights, { elementSize: 2 }),
    position: new Vec3(x - 26, 0, z + 36),
  })
  bed.quaternion.setFromEuler(-Math.PI / 2, 0, 0)
  world.addBody(bed)
  const rng = random(start ^ bridge.id)
  const pieces: { body: Body; model: Model; delay: number; impulse: Vec3; lever: Vec3 }[] = []
  structure(
    bridge,
    (x, y, z, w, h, d, pitch = 0) => {
      const model = new Model()
      const body = new Body({ mass: w * h * d, position: new Vec3(x, y, z), angularDamping: 0.18 })
      // Keep the mesh in world orientation. Only the arch collider is pitched.
      body.addShape(
        new Box(new Vec3(w * 0.485, h * 0.48, d * 0.48)),
        new Vec3(),
        new Quaternion().setFromEuler(pitch, 0, 0),
      )
      const dx = x - impact.x,
        dz = z - impact.z
      const distance = Math.hypot(dx, dz)
      const power = 5 / (1 + distance * 0.22)
      const impulse = new Vec3(dx / (distance + 1), rng() * 0.9 - 0.35, dz / (distance + 1)).scale(
        body.mass * power,
      )
      const lever = new Vec3((rng() - 0.5) * w, -h / 2, (rng() - 0.5) * d)
      pieces.push({ body, model, delay: Math.min(distance / 42, 1) + rng() * 0.08, impulse, lever })
      return model
    },
    true,
  )
  const material = paint.clone()
  const fragments = pieces.map(({ body, model, ...part }) => {
    const mesh = new T.Mesh(model.geometry(), material)
    const { x, y, z } = body.position
    mesh.geometry.translate(-x, -y, -z)
    mesh.receiveShadow = true
    scene.add(mesh)
    return { body, mesh, splashed: false, ...part }
  })
  // A single particle batch for all first contacts with the water. The
  // speed of each piece at entry determines how high its spray travels.
  const drops: { start: number; x: number; z: number; vx: number; vy: number; vz: number }[] = []
  const positions = new T.BufferAttribute(new Float32Array(3 * 48 * pieces.length), 3)
  const spray = new T.Points(new T.BufferGeometry(), new T.PointsMaterial({ color: '#cffbff', size: 0.32 }))
  spray.geometry.setAttribute('position', positions)
  spray.frustumCulled = false
  scene.add(spray)
  function splash(body: Body, start: number) {
    const speed = Math.min(7, -body.velocity.y)
    if (speed < 1) return
    const { x, z } = body.position
    const count = Math.min(48, 6 + body.mass)
    const width = body.aabb.upperBound.x - body.aabb.lowerBound.x
    const depth = body.aabb.upperBound.z - body.aabb.lowerBound.z
    for (let i = 0; i < count; i++) {
      const dx = rng() - 0.5,
        dz = rng() - 0.5
      drops.push({
        start,
        x: x + dx * width,
        z: z + dz * depth,
        vx: dx * speed,
        vy: rng() * speed,
        vz: dz * speed,
      })
    }
  }
  let elapsed = 0
  const step = 1 / 60
  return {
    start,
    draw(age: number) {
      while (elapsed + step <= age) {
        for (const fragment of fragments) {
          const { body, delay, impulse, lever } = fragment
          if (elapsed < delay) continue
          if (!body.world) {
            world.addBody(body)
            body.applyImpulse(impulse, lever)
          }
          // Water drag and partial buoyancy slow the plunge into the river.
          if (body.position.y < riverLevel) {
            if (!fragment.splashed) {
              fragment.splashed = true
              splash(body, elapsed)
            }
            body.linearDamping = 0.86
            body.angularDamping = 0.8
            body.force.y += body.mass * 3.6
          } else {
            body.linearDamping = 0.02
            body.angularDamping = 0.18
          }
        }
        world.step(step)
        elapsed += step
      }
      let count = 0
      for (const drop of drops) {
        const t = elapsed - drop.start
        const height = t * (drop.vy - 4.905 * t)
        if (height > 0)
          positions.setXYZ(count++, drop.x + t * drop.vx, riverLevel + height, drop.z + t * drop.vz)
      }
      spray.visible = count > 0
      spray.geometry.setDrawRange(0, count)
      positions.needsUpdate = spray.visible
      material.opacity = clamp(5 - age, 0, 1)
      const fading = material.opacity < 1
      if (material.transparent !== fading) {
        material.transparent = fading
        material.needsUpdate = true
      }
      for (const { mesh, body } of fragments) {
        mesh.position.copy(body.position)
        mesh.quaternion.copy(body.quaternion)
      }
    },
    dispose() {
      scene.remove(spray)
      spray.geometry.dispose()
      spray.material.dispose()
      material.dispose()
      for (const { mesh } of fragments) {
        scene.remove(mesh)
        mesh.geometry.dispose()
      }
    },
  }
}

export function crossing(scene: T.Scene, bridge: Bridge) {
  const model = new Model()
  structure(bridge, () => model)
  const deck = model.mesh(scene)
  const foundations = new Model()
  for (const side of [-1, 1])
    foundations.box('#89949a', bridge.x, -3.4, bridge.z + side * 22, bridge.w + 0.8, 6.7, 1.7)
  foundations.mesh(scene)
  let debris: ReturnType<typeof collapse> | undefined
  return (earth: Earth) => {
    const damage = earth.transit.broken.get(bridge.id)
    deck.visible = !damage
    const start = (damage?.until ?? 0) - BUILDING_RESET
    const age = (earth.now - start) / 1000
    if (debris && (debris.start !== start || age >= 5)) {
      debris.dispose()
      debris = undefined
    }
    if (!damage?.impact || age < 0 || age >= 5) return
    debris ??= collapse(scene, bridge, earth, damage.impact, start)
    debris.draw(age)
  }
}
