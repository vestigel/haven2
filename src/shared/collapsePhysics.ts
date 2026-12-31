import { Body, Box, Vec3, World } from 'cannon-es'
import { GRAVITY } from './physics.ts'
import { buildings, storey, type Part } from './map.ts'
import { clamp, position, random, type Point } from './math.ts'
import type { Motion, Topple } from './fall.ts'

type Section = {
  body: Body
  previous: Topple
  remaining: number
  force: Vec3
  lever: Vec3
  releaseTime: number
  resistance: number
}

function motion(body: Body, origin: Point): Motion {
  const { x, y, z, w } = body.quaternion
  return {
    origin,
    center: position(body.position),
    rotation: { x, y, z, w },
    velocity: position(body.velocity),
    spin: position(body.angularVelocity),
  }
}

// One world per room. Cannon solves contacts between the solid cores of
// sections. The outer panels can shear off individually on contact with the
// street, another building or a weapon, using the game's swept panel tests.
export class CollapsePhysics {
  private world = new World({ gravity: new Vec3(0, -GRAVITY, 0) })
  private sections = new Map<Topple, Section>()

  constructor() {
    // A secondary collapse can start inside another section. Let the cores
    // separate over several steps instead of flinging them out in one tick.
    this.world.defaultContactMaterial.contactEquationRelaxation = 10
  }

  release(panels: Part[], tip: Topple, now: number, toppling: Map<number, Topple>) {
    const id = panels[0].building
    const b = buildings[id]
    const base = b.base + tip.level * storey
    const height = (b.floors - tip.level) * storey
    // Vary fracture lines without consuming randomness from traffic or weapons.
    const rng = random((now ^ Math.imul(id + 1, 2654435761)) >>> 0)
    const jitter = () => rng() * 2 - 1
    const rate = Math.min(0.75, (3.4 + jitter() * 0.3) / Math.sqrt(height))
    const lean = Math.hypot(tip.x, tip.z)
    const ux = lean ? tip.x / lean : 0
    const uz = lean ? tip.z / lean : 0
    const width = b.w >= 12 ? b.w / 2 : b.w
    const depth = b.d >= 12 ? b.d / 2 : b.d
    for (let x = b.x - (b.w - width) / 2; x < b.x + b.w / 2; x += width)
      for (let z = b.z - (b.d - depth) / 2; z < b.z + b.d / 2; z += depth) {
        // Stagger the breaks across the footprint. Keep the roof with the
        // last walls, and assign each slab by its center, even at a seam.
        const column = panels.filter(
          (p) =>
            p.level > tip.level &&
            p.x >= x - width / 2 &&
            p.x < x + width / 2 &&
            p.z >= z - depth / 2 &&
            p.z < z + depth / 2,
        )
        for (let low = tip.level + 1, high; low <= b.floors; low = high + 1) {
          high = low + 1 + Math.floor(rng() * 3)
          if (high >= b.floors - 2) high = b.floors
          const group = column.filter((p) => p.level >= low && p.level <= high)
          if (!group.length) continue
          // A shear can release a single wall, a corner or an entire bay.
          // Fit its core to the actual material, not the original tower.
          const bottom = Math.min(...group.map((p) => p.y - p.h / 2))
          const h = Math.max(...group.map((p) => p.y + p.h / 2)) - bottom
          const y = bottom + h / 2
          const left = Math.max(x - width / 2, Math.min(...group.map((p) => p.x - p.w / 2)))
          const right = Math.min(x + width / 2, Math.max(...group.map((p) => p.x + p.w / 2)))
          const near = Math.max(z - depth / 2, Math.min(...group.map((p) => p.z - p.d / 2)))
          const far = Math.min(z + depth / 2, Math.max(...group.map((p) => p.z + p.d / 2)))
          const center = { x: (left + right) / 2, y, z: (near + far) / 2 }
          const body = new Body({
            mass: group.length,
            shape: new Box(new Vec3((right - left) * 0.37, h * 0.43, (far - near) * 0.37)),
            position: new Vec3(center.x, y, center.z),
            linearDamping: 0.045,
            angularDamping: 0.09,
          })
          // The unsupported edge can peel outward while the opposite
          // columns crush almost vertically. Use the local lever arm and
          // the actual offset of the load rather than a unit tipping force.
          const along = (center.x - b.x) * ux + (center.z - b.z) * uz
          const edge = clamp(along / ((b.w * Math.abs(ux) + b.d * Math.abs(uz)) / 2 || 1), -1, 1)
          const tilt = clamp(lean * (1 + (1 - lean) * (edge - 0.25) * 1.3), 0, 1)
          const releaseTime = 0.5 + 0.12 * jitter()
          const speed = rate * tilt * (y - base)
          const force = new Vec3(ux * speed, -rate * along * tilt * 0.6, uz * speed).scale(
            body.mass / releaseTime,
          )
          const inertia = body.inertia.x * uz ** 2 + body.inertia.z * ux ** 2
          const lever = new Vec3(0, Math.min(h / 2, inertia / (body.mass * (y - base))), 0)
          const scatter = 0.2 + 0.8 * tilt
          body.velocity.set(jitter() * scatter, 0, jitter() * scatter)
          body.angularVelocity.set(
            jitter() * 0.18 * scatter,
            jitter() * 0.24 * scatter,
            jitter() * 0.18 * scatter,
          )
          this.world.addBody(body)
          const span = { ...tip, motion: motion(body, center) }
          this.sections.set(span, {
            body,
            remaining: group.length,
            previous: { ...span },
            force,
            lever,
            releaseTime,
            // Lower floors buckle first. The reaction that briefly holds
            // back the upper floors fades as the failure travels upward.
            resistance: (1 - tilt) * clamp((y - base) / height, 0, 1),
          })
          for (const p of group) toppling.set(p.id, span)
        }
      }
  }

  step(dt: number) {
    if (!this.sections.size || dt <= 0) return
    for (const s of this.sections.values()) {
      if (s.releaseTime <= 0) continue
      const impulse = s.force.scale(Math.min(dt, s.releaseTime))
      impulse.y +=
        GRAVITY * s.body.mass * s.resistance * Math.min(dt, s.releaseTime) * Math.min(1, s.releaseTime * 2)
      s.body.applyImpulse(impulse, s.lever)
      s.releaseTime -= dt
    }
    this.world.step(dt)
    for (const [tip, section] of this.sections) {
      section.previous.motion = tip.motion
      tip.motion = motion(section.body, tip.motion!.origin)
    }
  }

  previous(tip: Topple) {
    return this.sections.get(tip)?.previous ?? tip
  }

  remove(tip: Topple) {
    const section = this.sections.get(tip)
    if (!section) return
    if (--section.remaining === 0) {
      this.world.removeBody(section.body)
      this.sections.delete(tip)
    } else if (section.remaining < section.body.mass / 2) {
      // Don't let a mostly empty hull block its neighbors.
      section.body.collisionFilterMask = 0
    }
  }

  impulse(tip: Topple, at: Point, direction: Point, strength = 1) {
    const body = this.sections.get(tip)?.body
    if (!body) return
    const offset = new Vec3(at.x, at.y, at.z).vsub(body.position)
    body.applyImpulse(
      new Vec3(direction.x * strength, direction.y * strength, direction.z * strength),
      offset,
    )
    tip.motion!.velocity = position(body.velocity)
    tip.motion!.spin = position(body.angularVelocity)
  }
}
