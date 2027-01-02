import { panelPose } from './fall.ts'
import { bridges, buildings, nearby, parts, surface, type Part } from './map.ts'
import { add, dist, forward, mix, position, rayBox, touchesSphere, type Point } from './math.ts'
import { contain, GRAVITY, impulse, tunnelContact, velocity } from './physics.ts'
import { hitbox, isVehicle, type Body, type SceneState } from './state.ts'
import { derail } from './train.ts'
import type { Simulation } from './simulation.ts'

export const LAUNCH_PIECES = 5
export const GRAB_RANGE = 28
const ballLifetime = 60_000
const pieceDiameter = 2.6
const speed = 48

export function pullPart(sim: Simulation, source: Part, owner: number) {
  const part = parts[source.id]
  const drop = sim.falling.get(part.id)
  const at = drop === undefined ? part : panelPose(part, drop, sim.toppling.get(part.id))
  if (drop === undefined) sim.breakPart(part, 'grab', owner)
  else sim.stopFall(part.id)
  const b = sim.create('block', at.x, at.y, at.z, part.w, part.h, part.d, part.style)
  b.source = part.id
  if (part.building < 0) b.until = sim.removed.get(part.id)!
  return b
}

function collectible(b: Body) {
  return isVehicle(b) || b.kind === 'npc' || b.kind === 'block' || b.kind === 'pad'
}

// Each pickup adds the same volume. Keep the bottom in contact as the radius changes.
function resize(ball: Body) {
  const diameter = pieceDiameter * Math.cbrt(ball.pieces!.length)
  ball.y += (diameter - ball.h) / 2
  ball.w = ball.d = ball.h = diameter
}

// The order of IDs gives each member a spot on a Fibonacci sphere. Reconstruct
// positions for server-side interactions such as attached pipe bombs.
export function arrangePieces(scene: SceneState, ball: Body) {
  const ids = ball.pieces!
  const c = Math.cos(ball.yaw),
    s = Math.sin(ball.yaw)
  const a = Math.cos(ball.pitch),
    b = Math.sin(ball.pitch)
  const r = ball.w * 0.38
  for (let i = 0; i < ids.length; i++) {
    const piece = scene.bodies.get(ids[i])
    if (!piece) continue
    const y = 1 - (2 * i + 1) / ids.length
    const width = Math.sqrt(1 - y * y)
    const theta = i * 2.399963229728653
    const x = width * Math.cos(theta),
      z = width * Math.sin(theta)
    const tilted = y * b + z * a
    piece.x = ball.x + r * (c * x - s * tilted)
    piece.y = ball.y + r * (a * y - b * z)
    piece.z = ball.z + r * (s * x + c * tilted)
  }
}

function attach(ball: Body, piece: Body) {
  ball.pieces!.push(piece.id)
  piece.holder = ball.id
  piece.grounded = piece.boosting = false
  piece.vx = piece.vy = piece.vz = piece.spin = 0
  resize(ball)
}

export function gather(sim: Simulation, p: Body) {
  const held = sim.bodies.get(p.held)
  if (held && !held.pieces && !collectible(held)) return

  const aim = forward(p.yaw, p.pitch)
  const candidates: { item: Body | Part; score: number }[] = []
  const consider = (item: Body | Part, penalty = 0, at: Point = item) => {
    const dx = at.x - p.x,
      dy = at.y - p.y - 0.6,
      dz = at.z - p.z
    const ahead = dx * aim.x + dy * aim.y + dz * aim.z
    const d2 = dx * dx + dy * dy + dz * dz
    if (ahead <= 0 || d2 > GRAB_RANGE ** 2 || d2 - ahead ** 2 > (3 + ahead * 0.55) ** 2) return
    candidates.push({ item, score: d2 + 2 * (d2 - ahead ** 2) + penalty })
  }
  const occupied = new Set([...sim.players()].map((q) => q.ride))
  for (const b of sim.bodies.values()) if (!b.holder && collectible(b) && !occupied.has(b.id)) consider(b)
  for (const { id } of nearby(p.x, p.z, GRAB_RANGE, p.y, GRAB_RANGE)) {
    if (sim.removed.has(id)) continue
    const part = parts[id]
    // Strip the facade before pulling the floors out from under the player.
    consider(part, part.kind === 'floor' || part.kind === 'roof' ? 200 : 0)
  }
  for (const [id, drop] of sim.falling) {
    const part = parts[id]
    consider(part, 0, panelPose(part, drop, sim.toppling.get(id)))
  }
  if (!candidates.length) return
  candidates.sort((a, b) => a.score - b.score)
  let ball = held
  if (!ball?.pieces) {
    ball = sim.create('ball', p.x, p.y, p.z, 0, 0, 0)
    ball.until = sim.now + ballLifetime
    ball.pieces = []
    ball.owner = ball.holder = p.id
    p.held = ball.id
    if (held) attach(ball, held)
  }
  for (const { item } of candidates.slice(0, 2)) {
    const piece = 'hp' in item ? item : pullPart(sim, item, p.id)
    sim.fx('grab', piece, 1, ball)
    attach(ball, piece)
  }
}

export function aimBall(sim: Simulation, ball: Body, p: Body, dt: number) {
  const radius = ball.w / 2
  const origin = { ...position(p), y: p.y + 0.8 }
  const front = forward(p.yaw)
  let reach = (p.ride ? 7 : 4.4) + radius
  // Stay on the near side of a facade so launch can't skip its first wall.
  for (const part of nearby(p.x, p.z, reach, origin.y, radius)) {
    if (sim.removed.has(part.id)) continue
    const t = rayBox(origin, front, part, reach)
    if (t > 0) reach = Math.min(reach, Math.max(radius + 1, t - radius))
  }
  Object.assign(ball, add(origin, front, reach))
  contain(ball)
  ball.y = Math.max(
    surface(ball.x, ball.z, sim.earth, p.y) + radius + 0.35,
    origin.y + reach * Math.sin(p.pitch),
  )
  ball.yaw = p.yaw
  ball.pitch -= dt * 1.25
  arrangePieces(sim, ball)
}

function removeBall(sim: Simulation, ball: Body) {
  if (!sim.bodies.delete(ball.id)) return false
  const holder = sim.bodies.get(ball.holder)
  if (holder?.held === ball.id) holder.held = 0
  return true
}

// Remove cargo directly. Ejecting each member creates a pile of overlapping
// colliders and repeatedly searches and resizes the same shrinking array.
export function destroyBall(sim: Simulation, ball: Body, reason: 'destroyed' | 'expired' = 'destroyed') {
  if (!removeBall(sim, ball)) return
  for (const id of ball.pieces!) {
    const piece = sim.bodies.get(id)
    if (!piece || piece.holder !== ball.id) continue
    if (piece.kind === 'npc' && piece.hp) sim.npcKilled(piece, ball.owner)
    sim.bodies.delete(id)
    sim.queueReplacement(piece)
  }
  ball.pieces!.length = 0
  // Send the final pose once. Clients can drop the visible scraps without
  // turning an unbounded amount of cargo into loose physics bodies.
  const { y, w, pitch, yaw, vx, vy, vz } = ball
  sim.clouds.push({
    breakup: reason === 'expired' ? { y, w, pitch, yaw, vx, vy, vz } : undefined,
    ...position(ball),
    y: ball.y - ball.h / 2,
    radius: ball.w / 2 + 1,
    height: ball.h + 1,
    // Use a distinct collapse dust key outside the building ID range.
    building: buildings.length + ball.id,
    start: sim.now,
  })
}

// Expired parts and respawning wrecks must also leave the aggregate.
export function unlinkPiece(sim: Simulation, ball: Body, piece: Body) {
  const ids = ball.pieces!
  if (ids.at(-1) === piece.id) ids.pop()
  else ids.splice(ids.indexOf(piece.id), 1)
  piece.holder = 0
  if (ids.length) resize(ball)
  else destroyBall(sim, ball)
}

export function releaseBall(sim: Simulation, ball: Body, launch: boolean) {
  if (!launch || ball.pieces!.length < LAUNCH_PIECES) return destroyBall(sim, ball)
  ball.holder = 0
  impulse(ball, ball.yaw, speed, 0)
  sim.fx('launch', ball, 1, undefined, 'swish')
}

// Each piece contributes the same mass and volume. Transfer the cargo in
// place so respawn timers and attachments survive, without triggering dust.
function mergeBalls(sim: Simulation, ball: Body, balls: readonly Body[]) {
  for (const other of balls) {
    if (other === ball || !other.pieces?.length || (ball.holder && !other.holder)) continue
    if (dist(ball, other) > (ball.w + other.w) / 2 || !removeBall(sim, other)) continue
    const share = other.pieces.length / (ball.pieces!.length + other.pieces.length)
    if (!ball.holder) {
      for (const key of ['x', 'z', 'vx', 'vy', 'vz'] as const) ball[key] = mix(ball[key], other[key], share)
      ball.y = mix(ball.y, other.y - (other.h - ball.h) / 2, share)
      if (velocity(ball)) ball.yaw = Math.atan2(ball.vx, -ball.vz)
    }
    for (const id of other.pieces) {
      sim.bodies.get(id)!.holder = ball.id
      ball.pieces!.push(id)
    }
    other.pieces.length = 0
    resize(ball)
    contain(ball)
  }
}

function impact(sim: Simulation, ball: Body, contacts?: readonly Body[]) {
  const r = ball.w / 2
  for (const hit of sim.earth.transit.targets(ball.x, ball.z, r))
    if (hit.id < 0 && !bridges.some((b) => b.rail && b.id === hit.id) && touchesSphere(ball, hit))
      sim.breakTransit(hit, ball.owner, ball)
  for (const part of nearby(ball.x, ball.z, r, ball.y, r)) {
    if (sim.removed.has(part.id) || !touchesSphere(ball, part)) continue
    attach(ball, pullPart(sim, part, ball.owner))
  }
  for (const [id, drop] of sim.falling) {
    if (touchesSphere(ball, panelPose(parts[id], drop, sim.toppling.get(id))))
      attach(ball, pullPart(sim, parts[id], ball.owner))
  }
  for (const b of contacts ?? sim.bodies.values()) {
    if (b === ball || b.holder || Math.abs(b.x - ball.x) > ball.w / 2 + 7) continue
    if (!touchesSphere(ball, hitbox(b)) || !sim.bodies.has(b.id)) continue
    if (b.kind === 'train') derail(sim, b, ball.owner)
    else if (b.kind === 'player' || b.kind === 'boss' || b.kind === 'robot')
      sim.hurt(b, b.hp, ball.owner, 'ball')
    else if (b.kind === 'drone' || b.kind === 'rocket') {
      sim.hurt(b, b.hp, b.owner)
      if (!ball.pieces!.length) return
    } else if (collectible(b)) {
      if (isVehicle(b)) {
        for (const p of sim.players()) if (p.ride === b.id) sim.hurt(p, p.hp, ball.owner, 'ball')
      }
      if (isVehicle(b) || b.kind === 'npc') sim.hurt(b, b.hp, ball.owner, 'crush')
      attach(ball, b)
    }
  }
}

function moveBall(sim: Simulation, ball: Body, dt: number) {
  const previous = position(ball)
  ball.x += ball.vx * dt
  ball.z += ball.vz * dt
  const r = ball.w / 2
  const space = tunnelContact(ball, sim, previous, ball.grounded)
  const floor = (space?.floor ?? surface(ball.x, ball.z, sim.earth, ball.y)) + r
  ball.vy -= GRAVITY * dt
  ball.y += ball.vy * dt
  if (space && ball.y + r > space.ceiling) {
    ball.y = space.ceiling - r
    ball.vy = Math.min(0, ball.vy)
  }
  ball.grounded = ball.y <= floor || (!space && ball.grounded && ball.y - floor < 0.5)
  if (ball.grounded) {
    ball.y = floor
    ball.vy = 0
  }
  ball.pitch -= (velocity(ball) * dt) / r
}

// Advance all spheres to the same instant before testing for contact. A
// second ball rolling alongside the first should never hit its old position.
export function rollBalls(sim: Simulation, balls: readonly Body[], dt: number, contacts?: readonly Body[]) {
  if (balls.length === 1 && balls[0].holder) return
  let fastest = speed
  for (const ball of balls) fastest = Math.max(fastest, velocity(ball), Math.abs(ball.vy))
  const steps = Math.max(1, Math.ceil((fastest * dt) / 0.8))
  for (let i = 0; i <= steps; i++) {
    if (i) for (const b of balls) if (b.pieces!.length && !b.holder) moveBall(sim, b, dt / steps)
    for (const b of balls) {
      if (!b.pieces!.length || (i && b.holder)) continue
      mergeBalls(sim, b, balls)
      if (b.holder) continue
      impact(sim, b, contacts)
      // A pickup can push the enlarged footprint over the edge on this same slice.
      contain(b)
    }
  }
  for (const b of balls) if (b.pieces!.length) arrangePieces(sim, b)
}
