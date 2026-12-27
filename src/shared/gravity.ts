import { buildings, nearby, storey, surface, type Part } from './map.ts'
import { add, forward, position, rayBox, touchesSphere } from './math.ts'
import { contain, impulse } from './physics.ts'
import { hitbox, isVehicle, type Body, type SceneState } from './state.ts'
import { derail } from './train.ts'
import type { Simulation } from './simulation.ts'

export const LAUNCH_PIECES = 5
export const GRAB_RANGE = 28
const ballLifetime = 60_000
const chargeLimit = 16
const pieceDiameter = 2.6
const maxDiameter = 3 * storey
export const MAX_BALL_PIECES = Math.ceil((maxDiameter / pieceDiameter) ** 3)
const speed = 48
const shedInterval = 0.9
// A hit on a charging ball should have time to scatter the piece clear of the beam.
const scattered = new WeakMap<Body, number>()

export function pullPart(sim: Simulation, part: Part, owner: number) {
  sim.breakPart(part, 'grab', owner)
  const b = sim.create('block', part.x, part.y, part.z, part.w, part.h, part.d, part.style)
  b.source = part.id
  if (part.building < 0) b.until = sim.removed.get(part.id)!
  return b
}

function collectible(b: Body) {
  return isVehicle(b) || b.kind === 'npc' || b.kind === 'block' || b.kind === 'pad'
}

// Each pickup adds the same volume. Keep the bottom in contact as the radius changes.
function resize(ball: Body) {
  const diameter = Math.min(maxDiameter, pieceDiameter * Math.cbrt(ball.pieces!.length))
  ball.y += (diameter - ball.h) / 2
  ball.w = ball.d = ball.h = diameter
}

// The order of IDs gives each member a spot on a Fibonacci sphere. Reconstruct
// the same positions from one rotating body in snapshots and between frames.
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
  const room = chargeLimit - (held?.pieces?.length ?? 0)
  if (room <= 0) return

  const aim = forward(p.yaw, p.pitch)
  const candidates: { item: Body | Part; score: number }[] = []
  const consider = (item: Body | Part, penalty = 0) => {
    const dx = item.x - p.x,
      dy = item.y - p.y - 0.6,
      dz = item.z - p.z
    const ahead = dx * aim.x + dy * aim.y + dz * aim.z
    const d2 = dx * dx + dy * dy + dz * dz
    if (ahead <= 0 || d2 > GRAB_RANGE ** 2 || d2 - ahead ** 2 > (3 + ahead * 0.55) ** 2) return
    candidates.push({ item, score: d2 + 2 * (d2 - ahead ** 2) + penalty })
  }
  const occupied = new Set([...sim.players()].map((q) => q.ride))
  for (const b of sim.bodies.values())
    if (!b.holder && collectible(b) && !occupied.has(b.id) && (scattered.get(b) ?? 0) <= sim.now) consider(b)
  for (const part of nearby(p.x, p.z, GRAB_RANGE, p.y, GRAB_RANGE)) {
    if (sim.removed.has(part.id)) continue
    // Strip the facade before pulling the floors out from under the player.
    consider(part, part.kind === 'floor' || part.kind === 'roof' ? 200 : 0)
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
  for (const { item } of candidates.slice(0, Math.min(2, room))) {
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
    surface(ball.x, ball.z, sim.craters, p.y) + radius + 0.35,
    origin.y + reach * Math.sin(p.pitch),
  )
  ball.yaw = p.yaw
  ball.pitch -= dt * 1.25
  arrangePieces(sim, ball)
}

// Remove cargo directly. Ejecting each member creates a pile of overlapping
// colliders and repeatedly searches and resizes the same shrinking array.
export function destroyBall(sim: Simulation, ball: Body) {
  if (!sim.bodies.delete(ball.id)) return
  const holder = sim.bodies.get(ball.holder)
  if (holder?.held === ball.id) holder.held = 0
  for (const id of ball.pieces!) {
    const piece = sim.bodies.get(id)
    if (!piece || piece.holder !== ball.id) continue
    sim.bodies.delete(id)
    sim.queueReplacement(piece)
  }
  ball.pieces!.length = 0
  sim.clouds.push({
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

function eject(sim: Simulation, ball: Body, yaw: number) {
  const b = sim.bodies.get(ball.pieces!.at(-1)!)!
  // Even the nearest corner of a diagonal panel must clear the pickup radius.
  const box = hitbox(b)
  const offset = ball.w / 2 + Math.hypot(box.w, box.d) / 2 + 0.2
  Object.assign(b, add(ball, forward(yaw), offset))
  b.y = Math.max(b.y, surface(b.x, b.z, sim.craters, b.y) + b.h / 2)
  unlinkPiece(sim, ball, b)
  if (ball.holder) scattered.set(b, sim.now + 800)
  if (b.kind === 'npc' && b.hp) b.stun = 1.5
  b.owner = ball.owner
  impulse(b, yaw, 5, 3.5)
  contain(b)
}

export function shed(sim: Simulation, ball: Body, count = 1) {
  if (count >= ball.pieces!.length) return destroyBall(sim, ball)
  while (count-- > 0) {
    // Throw pieces behind the moving contact patch to avoid eating them again.
    const side = ball.pieces!.length % 2 ? 1 : -1
    eject(sim, ball, ball.yaw + Math.PI + side * 0.85)
  }
  // The hit can arrive after this tick's movement, just before a snapshot.
  arrangePieces(sim, ball)
}

export function releaseBall(sim: Simulation, ball: Body, launch: boolean) {
  if (!launch || ball.pieces!.length < LAUNCH_PIECES) return destroyBall(sim, ball)
  ball.holder = 0
  ball.cooldown = shedInterval
  impulse(ball, ball.yaw, speed, 0)
  sim.fx('launch', ball, 1, undefined, 'swish')
}

function impact(sim: Simulation, ball: Body) {
  const r = ball.w / 2
  for (const part of nearby(ball.x, ball.z, r, ball.y, r)) {
    if (sim.removed.has(part.id) || !touchesSphere(ball, part)) continue
    if (ball.pieces!.length >= MAX_BALL_PIECES) sim.breakPart(part, 'crush', ball.owner)
    else attach(ball, pullPart(sim, part, ball.owner))
  }
  for (const b of sim.bodies.values()) {
    if (b === ball || b.holder || Math.abs(b.x - ball.x) > ball.w / 2 + 7) continue
    if (!touchesSphere(ball, hitbox(b))) continue
    if (b.kind === 'train') derail(sim, b)
    else if (b.kind === 'player' || b.kind === 'boss') sim.hurt(b, b.hp, ball.owner, 'ball')
    else if (b.kind === 'drone' || b.kind === 'rocket') {
      sim.hurt(b, b.hp, b.owner)
      if (!ball.pieces!.length) return
    } else if (collectible(b)) {
      if (isVehicle(b)) {
        for (const p of sim.players()) if (p.ride === b.id) sim.hurt(p, p.hp, ball.owner, 'ball')
      }
      if (isVehicle(b) || b.kind === 'npc') sim.hurt(b, b.hp, ball.owner, 'crush')
      if (ball.pieces!.length >= MAX_BALL_PIECES) {
        sim.bodies.delete(b.id)
        sim.queueReplacement(b)
      } else attach(ball, b)
    }
  }
}

export function rollBall(sim: Simulation, ball: Body, dt: number) {
  ball.cooldown -= dt
  while (ball.cooldown <= 0) {
    shed(sim, ball)
    if (!ball.pieces!.length) return
    ball.cooldown += shedInterval
  }
  const steps = Math.max(1, Math.ceil((speed * dt) / 0.8))
  const slice = dt / steps
  impact(sim, ball)
  for (let i = 0; i < steps && ball.pieces!.length; i++) {
    ball.x += ball.vx * slice
    ball.z += ball.vz * slice
    const r = ball.w / 2
    const floor = surface(ball.x, ball.z, sim.craters, ball.y) + r
    ball.vy -= 19 * slice
    ball.y += ball.vy * slice
    ball.grounded = ball.y <= floor || (ball.grounded && ball.y - floor < 0.5)
    if (ball.grounded) {
      ball.y = floor
      ball.vy = 0
    }
    ball.pitch -= (speed * slice) / r
    impact(sim, ball)
    // A pickup can push the enlarged footprint over the edge on this same slice.
    contain(ball)
  }
  arrangePieces(sim, ball)
}
