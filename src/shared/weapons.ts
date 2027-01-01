import { fireEyes, laserRange, playerEye } from './laserEyes.ts'
import { fallingHit } from './fall.ts'
import { alertWitnesses } from './pedestrians.ts'
import { aimBall, gather, GRAB_RANGE, LAUNCH_PIECES, pullPart, releaseBall, unlinkPiece } from './gravity.ts'
import { detach } from './bombs.ts'
import { launchNet } from './net.ts'
import { deployDrone } from './drones.ts'
import { attach, grappleTarget } from './grapple.ts'
import type { Simulation } from './simulation.ts'
import { add, facing, forward, position, rayBox, raySphere, type Box, type Point } from './math.ts'
import { nearScenery, nearby, surface, stairSteps, parts, type Part } from './map.ts'
import {
  camera,
  DERAIL_MS,
  GRAPPLE,
  NET_MISSILE,
  hitbox,
  isRocketCar,
  isTank,
  isVehicle,
  powerOn,
  type Body,
  type Input,
  type SceneState,
} from './state.ts'
import { impulse } from './physics.ts'

export function focus(sim: SceneState, p: Body, i: Input, limit = 120) {
  const { eye, front } = camera(sim, p, i.yaw, i.pitch)
  return trace(sim, p, eye, front, limit)
}
export function opponentVisible(sim: SceneState, viewer: Body, eye: Point, target: Body) {
  // Aim at the upper body so a floating tag cannot give away someone behind a wall.
  const dx = target.x - eye.x,
    dy = target.y + target.h * 0.3 - eye.y,
    dz = target.z - eye.z
  const d = Math.hypot(dx, dy, dz)
  if (!d) return true
  const hit = trace(sim, viewer, eye, { x: dx / d, y: dy / d, z: dz / d }, d).object
  return hit === target || (isVehicle(hit) && hit.id === target.ride)
}

export function trace(sim: SceneState, p: Body, eye: Point, front: Point, limit: number) {
  let distance = limit,
    object: Body | undefined,
    part: Part | undefined,
    transit = false
  for (const wall of nearScenery(eye.x, eye.z, limit, sim.earth))
    distance = Math.min(distance, rayBox(eye, front, wall, distance))
  if (sim.rising)
    for (const box of sim.rising.values()) distance = Math.min(distance, rayBox(eye, front, box, distance))
  const exclude = sim.bodies.get(p.held)
  for (const b of sim.bodies.values()) {
    if (b === p || b.id === p.ride || b === exclude || (b.holder && b.kind !== 'ball') || b.kind === 'rocket')
      continue
    const t = b.kind === 'ball' ? raySphere(eye, front, b) : rayBox(eye, front, hitbox(b), distance)
    if (t < distance) {
      distance = t
      object = b
    }
  }
  const tested = new Set<number>()
  for (let step = 0; step <= distance + 3; step += 0.55) {
    const v = add(eye, front, step)
    if (step < distance && surface(v.x, v.z, sim.earth, v.y) > v.y) {
      distance = step
      part = object = undefined
      transit = false
      break
    }
    if (step % 4 > 0.55) continue
    // Include narrow targets above the street, such as the canopy and
    // bridge trusses. Aim and projectile collision use the same live boxes.
    for (const hit of sim.earth.transit.targets(v.x, v.z, 4)) {
      const t = rayBox(eye, front, hit, distance)
      if (t < distance) {
        distance = t
        part = object = undefined
        transit = true
      }
    }
    for (const b of nearby(v.x, v.z, 4)) {
      if (tested.has(b.id) || sim.removed.has(b.id)) continue
      tested.add(b.id)
      const t =
        b.kind === 'stairs'
          ? Math.min(...stairSteps(b).map((step) => rayBox(eye, front, step, distance)))
          : rayBox(eye, front, b, distance)
      if (t < distance) {
        distance = t
        part = b
        transit = false
        object = undefined
      }
    }
  }
  const falling = fallingHit(sim, eye, front, distance)
  if (falling) {
    distance = falling.distance
    part = falling.part
    transit = false
    object = undefined
  }
  return { point: add(eye, front, distance), object, part, transit }
}
// Sweep the carried footprint, rather than teleporting it through a wall when
// the player swings the camera. A small tolerance allows adjacent masonry to slide.
export function moveHeld(sim: Simulation, b: Body, p: Body, i: Input) {
  const start = position(b)
  const target = add(
    { ...position(p), y: p.y + 1.1 },
    forward(i.yaw, i.pitch),
    b.kind === 'train' ? 11 : p.ride ? 7 : 4.6,
  )
  const box = hitbox(b)
  const motion = { x: target.x - b.x, y: target.y - b.y, z: target.z - b.z }
  const reach = Math.max(Math.abs(motion.x), Math.abs(motion.z)) * 0.32 + Math.max(box.w, box.d) / 2
  const obstacles: Box[] = nearScenery(b.x, b.z, reach, sim.earth)
  obstacles.push(...sim.rising.values())
  for (const wall of nearby(b.x, b.z, reach)) {
    if (sim.removed.has(wall.id)) continue
    if (wall.kind === 'stairs') obstacles.push(...stairSteps(wall))
    else obstacles.push(wall)
  }
  for (const other of sim.bodies.values())
    if (other !== b && other.kind === 'block' && !other.holder) obstacles.push(other)

  function sweep(v: Point) {
    let t = 0.32
    for (const wall of obstacles) {
      const k = rayBox(
        b,
        v,
        {
          x: wall.x,
          y: wall.y,
          z: wall.z,
          w: wall.w + box.w - 0.02,
          h: wall.h + box.h - 0.02,
          d: wall.d + box.d - 0.02,
        },
        t,
      )
      if (k > 0 && k < t) t = Math.max(0, k - 0.001)
    }
    Object.assign(b, add(b, v, t))
  }
  if (b.kind === 'block') {
    // Pull along the panel normal before sliding sideways. A diagonal sweep
    // alone jams a snug wall panel against its neighbours or the floor above.
    const part = parts[b.source]
    const slab = part?.kind === 'floor' || part?.kind === 'roof'
    const axes: (keyof Point)[] = slab ? ['y', 'x', 'z'] : part?.side % 2 ? ['x', 'z', 'y'] : ['z', 'x', 'y']
    for (const axis of axes) {
      const v = { x: 0, y: 0, z: 0 }
      v[axis] = motion[axis]
      if (v[axis]) sweep(v)
    }
  } else sweep(motion)
  b.y = Math.max(b.y, surface(b.x, b.z, sim.earth, b.y) + b.h / 2 + 0.18)
  b.vx = b.vy = b.vz = 0
  if (b.kind === 'train') {
    for (const car of sim.train) {
      if (car === b) continue
      car.x += b.x - start.x
      car.y += b.y - start.y
      car.z += b.z - start.z
    }
  }
}
export function detachHeld(sim: Simulation, b: Body) {
  const holder = sim.bodies.get(b.holder)
  if (holder?.pieces) unlinkPiece(sim, holder, b)
  else if (holder) release(sim, holder, false)
}

export function release(sim: Simulation, p: Body, launch: boolean) {
  const b = sim.bodies.get(p.held)
  p.held = 0
  if (!b) return
  if (b.pieces) return releaseBall(sim, b, launch)
  b.holder = 0
  b.vx = b.vy = b.vz = 0
  if (launch) {
    const i = sim.inputs.get(p.id)!
    impulse(b, i.yaw, 37 * Math.cos(i.pitch), 36 * Math.sin(i.pitch) + 4)
    if (b.kind !== 'bomb' && b.kind !== 'train') b.owner = p.id
    if (b.kind === 'npc') {
      b.stun = 2
    }
    sim.fx('launch', b, 1, undefined, 'swish')
  } else if (b.kind === 'block' || b.kind === 'pad') {
    // Snap vertical placements to the closest stack under the cursor.
    let y = surface(b.x, b.z, sim.earth, b.y)
    for (const v of nearby(b.x, b.z, 3)) {
      const top = v.y + v.h / 2
      if (
        !sim.removed.has(v.id) &&
        top <= b.y + 0.4 &&
        Math.abs(b.x - v.x) < (b.w + v.w) / 2 &&
        Math.abs(b.z - v.z) < (b.d + v.d) / 2
      )
        y = Math.max(y, top)
    }
    for (const v of sim.bodies.values()) {
      if (
        v === b ||
        v.kind !== 'block' ||
        v.y > b.y + 1 ||
        Math.abs(v.x - b.x) > (v.w + b.w) / 2 ||
        Math.abs(v.z - b.z) > (v.d + b.d) / 2
      )
        continue
      if (v.y + v.h / 2 >= y) {
        y = v.y + v.h / 2
        b.x = v.x
        b.z = v.z
      }
    }
    b.y = y + b.h / 2
  }
  if (b.kind === 'train') {
    for (const car of sim.train) Object.assign(car, { holder: 0, vx: b.vx, vy: b.vy, vz: b.vz })
    if (!sim.derailed) sim.record(p.id, 'trains')
    sim.thrownTrain = true
    sim.derailed = sim.now + DERAIL_MS
    sim.fx('derail', b)
  }
}
export function hold(sim: Simulation, p: Body, b: Body) {
  if (
    p.held ||
    b.kind === 'player' ||
    b.kind === 'boss' ||
    b.kind === 'robot' ||
    b.kind === 'drone' ||
    b.kind === 'ball' ||
    b.holder ||
    [...sim.players()].some((q) => q.ride === b.id)
  )
    return
  if (b.kind === 'train') {
    if ([...sim.players()].some((q) => sim.bodies.get(q.ride)?.kind === 'train')) return
    sim.thrownTrain = false
    for (const car of sim.train)
      Object.assign(car, { holder: p.id, owner: 0, grounded: false, vx: 0, vy: 0, vz: 0 })
  }
  if (b.kind === 'pad') b.owner = p.id
  if (b.kind === 'bomb') detach(b)
  if (b.kind === 'npc' && b.hp) alertWitnesses(sim, p, b)
  b.holder = p.id
  p.held = b.id
  b.grounded = false
  if (b.kind === 'npc') {
    b.owner = p.id
    b.stun = 1
  }
  sim.fx('grab', b)
}
export function armedBombs(scene: SceneState, owner: number) {
  const bombs: Body[] = []
  for (const b of scene.bodies.values()) if (b.kind === 'bomb' && b.owner === owner) bombs.push(b)
  return bombs
}

export function bulletDamage(object: Body, damage: number) {
  return damage * (isTank(object) ? 0.05 : object.kind === 'car' ? 0.1 : 1)
}
// Distinguish a held trigger from a second tap, including taps that arrive
// entirely between ticks. Placing or throwing consumes the rest of that press.
const gravityPress = new WeakMap<Body, 'gather' | 'wait'>()
export function updateWeapon(sim: Simulation, p: Body, i: Input, dt: number) {
  const fired = sim.queuedFire.delete(p.id)
  if (isRocketCar(sim.bodies.get(p.ride))) {
    gravityPress.delete(p)
    i.fire = false
    return
  }
  const held = sim.bodies.get(p.held)
  if (!held && !isTank(sim.bodies.get(p.ride)) && powerOn(sim, p.id, 'eyes')) {
    gravityPress.delete(p)
    if ((fired || i.fire) && p.cooldown <= 0) shoot(sim, p, i)
    return
  }
  if (p.weapon !== 4 || fired) gravityPress.delete(p)
  if (p.weapon !== 4) {
    if (held?.pieces) release(sim, p, false)
    if (p.weapon === GRAPPLE) {
      if (fired) shoot(sim, p, i)
    } else if ((fired || (i.fire && p.weapon !== 5 && p.weapon !== NET_MISSILE)) && p.cooldown <= 0)
      shoot(sim, p, i)
  } else if (i.use || i.respawn) gravityPress.set(p, 'wait')
  else if ((fired || i.fire) && p.cooldown <= 0) {
    const press = gravityPress.get(p)
    if (press === 'gather' || held?.pieces) {
      gather(sim, p)
      p.cooldown = 0.2
    } else if (!press) {
      gravityPress.set(p, held ? 'wait' : 'gather')
      shoot(sim, p, i)
    }
  }
  const carried = sim.bodies.get(p.held)
  if (carried?.pieces) {
    aimBall(sim, carried, p, dt)
    if (!i.fire && carried.pieces.length >= LAUNCH_PIECES) {
      release(sim, p, true)
      p.cooldown = 0.32
    }
  } else if (carried) moveHeld(sim, carried, p, i)
  if (!i.fire) gravityPress.delete(p)
}

export function shoot(sim: Simulation, p: Body, i: Input) {
  const ride = sim.bodies.get(p.ride)
  if (isRocketCar(ride)) return
  const tank = isTank(ride)
  const eyes = !tank && !p.held && powerOn(sim, p.id, 'eyes')
  if (eyes) {
    // Correct third-person parallax when the reticle is on a character, vehicle or narrow structure.
    const { object, point, transit } = focus(sim, p, i, laserRange)
    const from = playerEye(p, 0)
    const aim =
      object || (transit && Math.abs(i.pitch) < Math.PI / 2) ? add(point, from, -1) : forward(i.yaw, i.pitch)
    const length = Math.hypot(aim.x, aim.y, aim.z)
    fireEyes(
      sim,
      p,
      eyes,
      length ? { x: aim.x / length, y: aim.y / length, z: aim.z / length } : forward(i.yaw, i.pitch),
    )
    return
  }
  const weapon = tank ? 2 : i.weapon
  if (weapon === GRAPPLE && !p.held) {
    if (sim.now < p.grappleReadyAt || p.hook || i.respawn) return
    const hook = grappleTarget(sim, p, i.yaw, i.pitch)
    if (hook) {
      attach(p, hook, i)
      sim.record(p.id, 'grappleShots')
      sim.fx('throw', p)
    }
    return
  }
  if (weapon === NET_MISSILE && !p.held) return launchNet(sim, p, i)
  p.cooldown = tank ? 1.25 : [0.105, 0.88, 0.66, 0.32, 0.6, 0.32, 0.32][weapon - 1]
  if (p.held) {
    if (!tank) sim.record(p.id, 'gravityShots')
    release(sim, p, !tank)
    return
  }
  if (weapon === 5) {
    deployDrone(sim, p, i.targetId)
    return
  }
  const { point, object, part } = focus(sim, p, i, weapon === 4 ? GRAB_RANGE : 130)
  if (weapon === 4) {
    sim.record(p.id, 'gravityShots')
    if (object) hold(sim, p, object)
    else if (part) hold(sim, p, pullPart(sim, part, p.id))
    return
  }
  sim.record(
    p.id,
    tank ? 'tankShots' : weapon === 2 ? 'launcherShots' : weapon === 3 ? 'pipeBombs' : 'rifleShots',
  )
  if (weapon === 1 || weapon === 2) alertWitnesses(sim, p)
  const from =
    tank && ride
      ? add({ ...position(ride), y: ride.y + 0.95 }, forward(i.yaw, i.pitch), 1.4)
      : add(
          add({ ...position(p), y: p.y + 0.49 }, forward(i.yaw + Math.PI / 2), 0.37),
          forward(i.yaw, i.pitch),
          0.68,
        )
  // When looking straight into a low ceiling or close wall the modeled
  // barrel can be on the far side. Start inside the player's free space.
  if (sim.earth.columns.size && from.y - 0.11 <= surface(from.x, from.z, sim.earth, from.y + 0.11))
    Object.assign(from, { x: p.x, y: p.y + 0.49, z: p.z })
  const yaw = facing(from, point)
  const pitch =
    Math.abs(i.pitch) === Math.PI / 2
      ? i.pitch
      : Math.atan2(point.y - from.y, Math.hypot(point.x - from.x, point.z - from.z))
  if (weapon === 2 || weapon === 3) {
    const rocket = weapon === 2,
      b = sim.create(rocket ? 'rocket' : 'bomb', from.x, from.y, from.z, 0.22, 0.22, 0.22, tank ? 1 : 0)
    const v = forward(yaw, pitch + (rocket ? 0 : 0.27 * Math.cos(pitch))),
      speed = tank ? 78 : rocket ? 53 : 21
    b.vx = v.x * speed
    b.vy = v.y * speed
    b.vz = v.z * speed
    b.owner = p.id
    b.yaw = yaw
    b.pitch = pitch
    if (rocket) b.until = sim.now + 3200
    sim.fx(rocket ? 'launch' : 'throw', from)
  } else {
    sim.gunshot(from, point, weapon === 1)
    if (object) {
      if (object.kind === 'car' && point.y < object.y - 0.06) {
        const side = (point.x - object.x) * Math.cos(object.yaw) + (point.z - object.z) * Math.sin(object.yaw)
        const rear = (point.z - object.z) * Math.cos(object.yaw) - (point.x - object.x) * Math.sin(object.yaw)
        object.tires |= (side > 0 ? 2 : 1) * (rear > 0 ? 4 : 1)
      }
      sim.hurt(object, bulletDamage(object, 24), p.id)
      if (object.kind === 'npc') impulse(object, yaw, 6, 3)
    }
    if (part && sim.falling.has(part.id)) {
      const tip = sim.toppling.get(part.id)
      if (tip) sim.collapsePhysics.impulse(tip, point, forward(yaw, pitch), 12)
      sim.stopFall(part.id)
      sim.fx('debris', point)
    } else if (part && sim.rng() < (part.kind === 'crate' ? 0.55 : 0.19)) sim.breakPart(part, 'bullet')
    if (object || part)
      sim.fx(
        'hit',
        point,
        1,
        undefined,
        object?.kind === 'player' || object?.kind === 'npc' || object?.kind === 'boss'
          ? 'flesh_hit'
          : undefined,
      )
  }
}
