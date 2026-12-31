import { Body, Box, Vec3, World } from 'cannon-es'
import { GRAVITY } from './physics.ts'
import { buildings, storey, type Part } from './map.ts'
import { position, random, type Point } from './math.ts'
import type { Motion, Topple } from './fall.ts'

type Section = {
  body: Body
  previous: Topple
  remaining: number
  force: Vec3
  lever: Vec3
  releaseTime: number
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
          // Higher storeys may already have broken away in an earlier fall.
          const bottom = Math.min(...group.map((p) => p.y - p.h / 2))
          const h = Math.max(...group.map((p) => p.y + p.h / 2)) - bottom
          const y = bottom + h / 2
          const body = new Body({
            mass: group.length,
            shape: new Box(new Vec3(width * 0.4, h * 0.45, depth * 0.4)),
            position: new Vec3(x, y, z),
            linearDamping: 0.045,
            angularDamping: 0.09,
          })
          // The collapsing supports push the upper floors sideways until
          // the section tears free. Apply the load above its center of mass
          // to generate a tipping torque as well as lateral momentum.
          const along = (x - b.x) * tip.x + (z - b.z) * tip.z
          const releaseTime = 0.5 + 0.12 * jitter()
          const speed = rate * (y - base)
          const force = new Vec3(tip.x * speed, -rate * along * 0.6, tip.z * speed).scale(
            body.mass / releaseTime,
          )
          const inertia = body.inertia.x * tip.z ** 2 + body.inertia.z * tip.x ** 2
          const lever = new Vec3(0, Math.min(h / 2, inertia / (body.mass * (y - base))), 0)
          body.velocity.set(jitter(), 0, jitter())
          body.angularVelocity.set(jitter() * 0.18, jitter() * 0.24, jitter() * 0.18)
          this.world.addBody(body)
          const span = { ...tip, motion: motion(body, { x, y, z }) }
          this.sections.set(span, {
            body,
            remaining: group.length,
            previous: { ...span },
            force,
            lever,
            releaseTime,
          })
          for (const p of group) toppling.set(p.id, span)
        }
      }
  }

  step(dt: number) {
    if (!this.sections.size || dt <= 0) return
    for (const s of this.sections.values()) {
      if (s.releaseTime <= 0) continue
      s.body.applyImpulse(s.force.scale(Math.min(dt, s.releaseTime)), s.lever)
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
