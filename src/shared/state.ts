import { clamp, forward, add, rayBox, type Point, type Box } from './math.ts'
import { panelPose, type Topple } from './fall.ts'
import { tunnel } from './subway.ts'
import { ERUPTION_MS } from './volcano.ts'
import { nearScenery, buildings, parts, stairSteps, surface, nearby, storey, type Earth } from './map.ts'

export function displayName(name: string) {
  return (
    Array.from(
      name
        .normalize()
        .replace(/[^\p{L}\p{M}\p{N} _.'-]/gu, '')
        .trim(),
    )
      .slice(0, 16)
      .join('') || 'Guest'
  )
}

export const weapons = [
  'Assault rifle',
  'Launcher',
  'Pipe bomb',
  'Gravity gun',
  'Attack drone',
  'Grapple gun',
  'Net Missle',
]
export const GRAPPLE = 6
export const NET_MISSILE = 7
export const NET_ROCKET = 2
export const isNetRocket = (b: Body) => b.kind === 'rocket' && b.style === NET_ROCKET
export const skinTones = [
  '#ffe0c2',
  '#a9603e',
  '#f4b385',
  '#704333',
  '#ebc5a0',
  '#8e5137',
  '#d68e59',
  '#53352e',
]
export const colors = [
  '#ffbd16',
  '#19bdcf',
  '#f44033',
  '#8a72f6',
  '#fd7650',
  '#4ab06d',
  '#eff6fc',
  '#adf429',
  '#10e6ff',
]
// Car styles are stable across saved rooms and the wire format.
export const COMET = 7
export const JETSTREAM = 8
export const isRocketCar = (b?: Body) => b?.kind === 'car' && b.style === JETSTREAM
export const isSpeedCar = (b?: Body) => b?.kind === 'car' && b.style === COMET
export const TANK_HP = 100_000
export const BOSS_HP = 2400
export const BUILDING_RESET = 60_000
export const CAR_HP = 150
export const DERAIL_MS = 30_000
export const LOOSE_BLOCK_MS = 10_000
export const TANK_BLAST = 17
export const NUKE_BLAST = 52
export const NUKE_DUST_MS = 60_000
export const COLLAPSE_DUST_MS = 10_000
export const NUKE_RESPAWN = 300_000
export const CAR_HEIGHT = 1.48
export const crushed = (b: Body) => b.kind === 'car' && !b.hp && b.h < 0.5
export const isTank = (b?: Body) => b?.kind === 'tank'
export const isVehicle = (b?: Body): b is Body & { kind: 'tank' | 'car' } =>
  b?.kind === 'car' || b?.kind === 'tank'
export const RESPAWN = 30_000
export const RESET = 900_000
export const BREATH_MS = 15_000
export const STEP = 1 / 30
export const MOVE_SCALE = 1.5
export const TRAIN_SPEED = 8
export const TRAIN_AXLE = 4.3
export const GRIND_SPEED = 42
export const ROOM = 'ocean'
export const ROOM_PATH = '/room/' + ROOM
export const MAX_PLAYERS = 8
export type Input = {
  move: number
  strafe: number
  yaw: number
  pitch: number
  weapon: number
  targetId: number
  fire: boolean
  detonate: boolean
  jump: boolean
  use: boolean
  sprint: boolean
  brake: boolean
  respawn: boolean
}
export const idle = (): Input => ({
  move: 0,
  strafe: 0,
  yaw: 0,
  pitch: -0.157,
  weapon: 1,
  targetId: 0,
  fire: false,
  detonate: false,
  jump: false,
  use: false,
  sprint: false,
  brake: false,
  respawn: false,
})
export function parseInput(data: unknown): Input | null {
  if (!data || typeof data !== 'object') return null
  const i = data as Input
  const n = (v: number, max = 1) => (Number.isFinite(v) ? clamp(v, -max, max) : 0)
  return {
    move: n(i.move),
    strafe: n(i.strafe),
    yaw: n(i.yaw, 1e5),
    pitch: n(i.pitch, Math.PI / 2),
    weapon: clamp(Math.floor(n(i.weapon, weapons.length)), 1, weapons.length),
    targetId: Number.isSafeInteger(i.targetId) && i.targetId > 0 ? i.targetId : 0,
    // An unknown slot must never fire the last supported weapon.
    fire: !!i.fire && Number.isInteger(i.weapon) && i.weapon >= 1 && i.weapon <= weapons.length,
    detonate: i.detonate === true,
    jump: !!i.jump,
    use: !!i.use,
    sprint: !!i.sprint,
    brake: !!i.brake,
    respawn: !!i.respawn,
  }
}
export type Kind =
  | 'player'
  | 'npc'
  | 'boss'
  | 'robot'
  | 'tank'
  | 'car'
  | 'pad'
  | 'block'
  | 'train'
  | 'drone'
  | 'bomb'
  | 'rocket'
  | 'ball'
export type Hook = Point & { length: number } & ({ kind: 'edge'; part: number } | { kind: 'zipline' })
export type Body = Box & {
  id: number
  kind: Kind
  vx: number
  vy: number
  vz: number
  yaw: number
  pitch: number
  roll: number
  hp: number
  style: number
  grounded: boolean
  boosting: boolean
  until: number
  owner: number
  source: number
  // A player holds a single body. A gravity ball holds its ordered cargo in turn.
  holder: number
  pieces?: number[]
  // Clients only need the count for the charge indicator.
  pieceCount?: number
  held: number
  ladder: number
  ride: number
  grind?: { distance: number; direction: number; side: number }
  weapon: number
  tires: number
  name: string
  kills: number
  // Server-only. Summoned pedestrians never join the permanent route population.
  summonedFor?: number
  aggressor: number
  swing: number
  cooldown: number
  hook?: Hook
  grappleFlight: boolean
  // Server-only drag after letting go of a zipline.
  ziplineCoast?: boolean
  grappleReadyAt: number
  airTime: number
  environmentDeath?: 'earth' | 'lava'
  drownAt: number
  // Undefined when free, zero while falling, then the release deadline.
  netUntil?: number
  target: number
  stun: number
  immune: number
  spin: number
}
export function body(
  id: number,
  kind: Kind,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  style = 0,
): Body {
  return {
    id,
    kind,
    x,
    y,
    z,
    w,
    h,
    d,
    style,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    hp:
      kind === 'tank'
        ? TANK_HP
        : kind === 'boss' || kind === 'robot'
          ? BOSS_HP
          : kind === 'car'
            ? CAR_HP
            : 100,
    grounded: false,
    boosting: false,
    until: 0,
    owner: 0,
    source: -1,
    holder: 0,
    held: 0,
    ladder: 0,
    ride: 0,
    grind: undefined,
    weapon: 1,
    tires: 0,
    name: '',
    kills: 0,
    aggressor: 0,
    swing: 0,
    cooldown: 0,
    hook: undefined,
    grappleFlight: false,
    grappleReadyAt: 0,
    airTime: 0,
    environmentDeath: undefined,
    drownAt: 0,
    netUntil: undefined,
    target: 0,
    stun: 0,
    immune: 0,
    spin: 0,
  }
}
export type Effect = Point & {
  type:
    'blast' | 'shot' | 'hit' | 'debris' | 'bounce' | 'derail' | 'horn' | 'grab' | 'launch' | 'crash' | 'throw'
  sound?: 'rifle' | 'flesh_hit' | 'collapse' | 'crash_heavy' | 'swish'
  from?: Point
  scale: number
}
export type Nuke = Point & { owner: number; target: number; remaining: number; until?: number }
export const powerNames = {
  mob: 'Mob attack',
  freeze: 'Ice block',
  night: 'Nightmare',
  robot: 'Laser robot',
  winter: 'Black ice',
  volcano: 'Volcano',
  eyes: 'Laser eyes',
} as const
export type PowerKind = keyof typeof powerNames
export const powerDuration: Record<PowerKind, number> = {
  mob: 15_000,
  freeze: 10_000,
  night: 20_000,
  robot: 0,
  winter: 20_000,
  volcano: ERUPTION_MS,
  eyes: 30_000,
}
export const DROP_LIFETIME = 60_000
export type Drop = Point & { kind: PowerKind; until: number }
export type Robot = { id: number; destination?: Point; aim?: Point; lock?: Point; pulse?: number }
export type Power = {
  kind: PowerKind
  owner: number
  target: number
  // Zero for robots and while a newly frozen target is falling.
  until: number
  robot?: Robot
  beam?: { direction: Point; until: number }
}
export function powerOn(s: SceneState, id: number, kind: PowerKind) {
  return s.powers?.find((power) => power.target === id && power.kind === kind)
}
export function restrained(s: SceneState, p: Body) {
  return p.netUntil !== undefined || !!powerOn(s, p.id, 'freeze')
}
export type Elimination = { killer: number; victim: number; killerName: string; victimName: string }
export type Cloud = Point & {
  building: number
  radius: number
  height: number
  start: number
  breakup?: Pick<Body, 'y' | 'w' | 'pitch' | 'yaw' | 'vx' | 'vy' | 'vz'>
}
export function cloudKey(c: Cloud) {
  return [c.building, c.start, c.x, c.y, c.z].join('/')
}
export type SceneState = {
  drops?: Drop[]
  powers?: Power[]
  clouds?: Cloud[]
  marshalNuke?: Nuke
  nuke?: Nuke
  falling?: Map<number, number>
  toppling?: Map<number, Topple>
  rising?: Map<number, Box>
  covers?: number[]
  bodies: Map<number, Body>
  removed: Map<number, number>
  earth: Earth
  earthRiseAt?: number
}
// Individual members ride inside one collision shape.
export function ballHolding(scene: SceneState, b: Body) {
  if (!b.holder) return
  const holder = scene.bodies.get(b.holder)
  if (holder?.kind === 'ball') return holder
}

export function hitbox(b: Body): Box {
  if (!isVehicle(b) && b.kind !== 'train') return b
  const c = Math.abs(Math.cos(b.yaw)),
    s = Math.abs(Math.sin(b.yaw))
  return { x: b.x, y: b.y, z: b.z, w: c * b.w + s * b.d, h: b.h, d: c * b.d + s * b.w }
}
function cameraObstacles(state: SceneState, p: Body, target: Body, reach: number) {
  const { x, y, z } = target
  const boxes: Box[] = nearScenery(x, z, reach, state.earth)
  for (const part of nearby(x, z, reach, y, reach)) {
    if (state.removed.has(part.id)) continue
    if (part.kind === 'stairs') boxes.push(...stairSteps(part))
    else boxes.push(part)
  }
  if (state.rising) boxes.push(...state.rising.values())
  if (state.falling) {
    for (const [id, drop] of state.falling) {
      const part = panelPose(parts[id], drop, state.toppling?.get(id))
      if (Math.abs(part.x - x) < reach + part.w && Math.abs(part.z - z) < reach + part.d) boxes.push(part)
    }
  }
  for (const b of state.bodies.values()) {
    if (b.id === p.id || b.id === p.ride || b.ride || b.kind === 'bomb' || b.kind === 'rocket') continue
    if (ballHolding(state, b)) continue
    const range = reach + Math.max(b.w, b.d) * 0.7
    if (Math.abs(b.x - x) > range || Math.abs(b.z - z) > range || Math.abs(b.y - y) > reach + b.h / 2)
      continue
    boxes.push(hitbox(b))
  }
  // Allow room for the near plane at the edges of walls and thin floor panels.
  return boxes.map(({ x, y, z, w, h, d }) => ({ x, y, z, w: w + 0.34, h: h + 0.34, d: d + 0.34 }))
}

export function camera(state: SceneState, p: Body, yaw: number, pitch: number) {
  const ride = state.bodies.get(p.ride)
  const target = isVehicle(ride) ? ride : p
  const front = forward(yaw, pitch),
    right = forward(yaw + Math.PI / 2)
  const inside =
    !ride &&
    (p.y < tunnel.ceiling ||
      buildings.some(
        (b) =>
          Math.abs(p.x - b.x) < b.w / 2 + 1 &&
          Math.abs(p.z - b.z) < b.d / 2 + 1 &&
          p.y < b.base + b.floors * storey,
      ))
  const flight = isRocketCar(ride) && !ride?.grounded
  const length = flight
    ? 14.5
    : isSpeedCar(ride)
      ? 10
      : inside
        ? 3
        : isTank(ride)
          ? 11
          : ride?.kind === 'car'
            ? 8
            : ride
              ? 9
              : 5.8
  const shoulder = ride || p.ladder ? 0 : inside ? 0.67 : 1.05
  const height = flight ? 1.5 : inside ? 0.67 : isTank(ride) ? 3.35 : ride?.kind === 'car' ? 2.14 : 1.59
  const obstacles = cameraObstacles(state, p, target, length + height + 1)

  // Sweep all the way from the subject, including the vertical and shoulder
  // offsets. Starting above the head can put the entire sweep on the next floor.
  function sweep(side: number, lift: number, distance = length) {
    const delta = add({ x: 0, y: lift, z: 0 }, front, -distance)
    const offset = add(delta, right, side)
    let fraction = 1
    for (const box of obstacles) fraction = Math.min(fraction, rayBox(target, offset, box, fraction))
    const steps = Math.ceil((fraction * (distance + lift + side)) / 0.18)
    for (let i = 1; i <= steps; i++) {
      const pt = add(target, offset, (fraction * i) / steps)
      if (pt.y < surface(pt.x, pt.z, state.earth, pt.y + 0.18) + 0.18) {
        fraction *= (i - 1) / steps
        break
      }
    }
    return { eye: add(target, offset, fraction), fraction }
  }
  let view = sweep(shoulder, height)
  // Tuck in under a ceiling or around a corner before resorting to a tight zoom.
  if (view.fraction < 0.85) {
    const centered = sweep(0, height * 0.42)
    if (centered.fraction > view.fraction + 0.12) view = centered
  }
  // Keep the reticle off the player's back when the wall is directly behind.
  if (shoulder && view.fraction * length < 1.5) {
    const close = sweep(0.54, 0.55, view.fraction * length)
    if (close.fraction > 0.9) view = close
  }
  return { eye: view.eye, front }
}
