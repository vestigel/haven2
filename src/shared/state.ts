import { clamp, forward, add, type Point, type Box } from './math.ts'
import { nearSubway, tunnel } from './subway.ts'
import { buildings, stairSteps, surface, nearby, type Crater } from './map.ts'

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

export const weapons = ['Assault rifle', 'Launcher', 'Pipe bomb', 'Gravity gun', 'Attack drone']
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
export const colors = ['#ffbd16', '#19bdcf', '#f44033', '#8a72f6', '#fd7650', '#4ab06d', '#eff6fc']
export const TANK_HP = 100_000
export const BOSS_HP = 2400
export const BUILDING_RESET = 600_000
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
export const STEP = 1 / 30
export const MOVE_SCALE = 1.5
export const TRAIN_SPEED = 8
export const MAX_PLAYERS = 8
export const MAX_BOMBS = 8
export type Input = {
  move: number
  strafe: number
  yaw: number
  pitch: number
  weapon: number
  fire: boolean
  detonate: boolean
  jump: boolean
  use: boolean
  drop: boolean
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
  fire: false,
  detonate: false,
  jump: false,
  use: false,
  drop: false,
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
    pitch: clamp(n(i.pitch, 1.45), -1.45, 1.35),
    weapon: clamp(Math.floor(n(i.weapon, weapons.length)), 1, weapons.length),
    fire: !!i.fire,
    detonate: i.detonate === true,
    jump: !!i.jump,
    use: !!i.use,
    drop: !!i.drop,
    sprint: !!i.sprint,
    brake: !!i.brake,
    respawn: !!i.respawn,
  }
}
export type Kind =
  'player' | 'npc' | 'boss' | 'tank' | 'car' | 'pad' | 'block' | 'train' | 'drone' | 'bomb' | 'rocket'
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
  until: number
  owner: number
  source: number
  holder: number
  held: number
  ladder: number
  ride: number
  weapon: number
  tires: number
  name: string
  kills: number
  aggressor: number
  swing: number
  cooldown: number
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
    hp: kind === 'tank' ? TANK_HP : kind === 'boss' ? BOSS_HP : 100,
    grounded: false,
    until: 0,
    owner: 0,
    source: -1,
    holder: 0,
    held: 0,
    ladder: 0,
    ride: 0,
    weapon: 1,
    tires: 0,
    name: '',
    kills: 0,
    aggressor: 0,
    swing: 0,
    cooldown: 0,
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
export type Nuke = Point & { owner: number; target: number; remaining: number }
export type Elimination = { killer: number; victim: number; killerName: string; victimName: string }
export type Cloud = Point & { building: number; radius: number; height: number; start: number }
export type SceneState = {
  clouds?: Cloud[]
  marshalNuke?: Nuke
  nuke?: Nuke
  falling?: Map<number, number>
  bodies: Map<number, Body>
  removed: Map<number, number>
  craters: Crater[]
}
export function hitbox(b: Body): Box {
  if (!isVehicle(b) && b.kind !== 'train') return b
  const c = Math.abs(Math.cos(b.yaw)),
    s = Math.abs(Math.sin(b.yaw))
  return { x: b.x, y: b.y, z: b.z, w: c * b.w + s * b.d, h: b.h, d: c * b.d + s * b.w }
}
export function camera(state: SceneState, p: Body, yaw: number, pitch: number) {
  const ride = state.bodies.get(p.ride)
  const front = forward(yaw, pitch),
    right = forward(yaw + Math.PI / 2)
  const inside =
    !ride &&
    (p.y < tunnel.ceiling ||
      buildings.some(
        (b) => Math.abs(p.x - b.x) < b.w / 2 + 1 && Math.abs(p.z - b.z) < b.d / 2 + 1 && p.y < b.floors * 3.6,
      ))
  const length = inside ? 3 : isTank(ride) ? 11 : ride?.kind === 'car' ? 8 : ride ? 9 : 5.98
  const shoulder = ride || p.ladder ? 0 : inside ? 0.67 : 1.05
  const start = {
    x: p.x,
    y: p.y + (inside ? 0.67 : isTank(ride) ? 2.35 : ride?.kind === 'car' ? 1.75 : 1.59),
    z: p.z,
  }
  // Keep the camera between the avatar and walls, including freshly exposed interiors.
  let eye = start
  const obstacles: Box[] = nearSubway(p.x, p.z, length + 1)
  for (const part of nearby(p.x, p.z, length + 1, start.y, Math.abs(front.y) * length + 0.25)) {
    if (state.removed.has(part.id)) continue
    if (part.kind === 'stairs') obstacles.push(...stairSteps(part))
    else obstacles.push(part)
  }
  for (let t = 0.2; t <= length + 0.01; t += 0.2) {
    const pt = add(add(start, front, -t), right, shoulder * Math.min(t / 2, 1))
    if (pt.y < surface(pt.x, pt.z, state.craters, p.y) + 0.22) break
    let blocked = false
    for (const b of obstacles) {
      if (
        Math.abs(pt.x - b.x) < b.w * 0.5 + 0.18 &&
        Math.abs(pt.y - b.y) < b.h * 0.5 + 0.18 &&
        Math.abs(pt.z - b.z) < b.d * 0.5 + 0.18
      ) {
        blocked = true
        break
      }
    }
    if (blocked) break
    eye = pt
  }
  return { eye, front }
}
