import { earthLift } from './earth.ts'
import type { Volcano } from './volcano.ts'
import { cloudPart } from './sky.ts'
import {
  ballHolding,
  body,
  cloudKey,
  weapons,
  type Elimination,
  type Body,
  type Effect,
  type SceneState,
} from './state.ts'
import { buildings, Earth, parts, risingBox } from './map.ts'
import type { Simulation } from './simulation.ts'
import type { Topple } from './fall.ts'

const fields = [
  'x',
  'y',
  'z',
  'vx',
  'vy',
  'vz',
  'yaw',
  'pitch',
  'roll',
  'hp',
  'tires',
  'holder',
  'held',
  'ride',
  'weapon',
  'stun',
  'target',
  'grounded',
  'owner',
  'ladder',
  'source',
  'boosting',
] as const
const round = (n: number) => Math.round(n * 100) / 100
// Nonnegative attachment IDs refer to building parts.
const RAIL = -1
const ZIPLINE = -2
const AIRBORNE = -3
const NETTED = -4
const BREATH = -6
const EARTH = -7
const LAVA = -8
type Row = ReturnType<typeof row>
function row(b: Body) {
  const values = [b.id, ...fields.map((k) => round(Number(b[k])))]
  if (b.kind === 'player') {
    values.push(b.kills, b.grappleReadyAt, Number(b.grappleFlight))
    if (b.drownAt) values.push(BREATH, b.drownAt)
    const h = b.hook,
      g = b.grind
    if (b.environmentDeath) values.push(b.environmentDeath === 'earth' ? EARTH : LAVA)
    else if (g) values.push(RAIL, round(g.distance), g.direction, g.side)
    else if (h)
      values.push(h.kind === 'edge' ? h.part : ZIPLINE, round(h.x), round(h.y), round(h.z), round(h.length))
    else if (b.netUntil !== undefined) values.push(NETTED, b.netUntil)
    else if (b.airTime > 0.5) values.push(AIRBORNE, round(b.airTime))
  }
  if (b.kind === 'npc') values.push(b.aggressor, round(b.swing))
  if (b.kind === 'car') values.push(b.h)
  if (b.pieces) values.push(b.w, b.pieces.length)
  return values
}
type Schema = [number, Body['kind'], number, number, number, number, number, string]
type FallingSpan = { tip: Topple; drop: number; ids: number[] }

// Keep quaternion precision high enough for the far corners of a section.
// Copy all mutable state so later impulses cannot change an earlier packet.
function snapshotTip(tip: Topple): Topple {
  const m = tip.motion
  if (!m) return tip
  const vector = ({ x, y, z }: typeof m.center) => ({ x: round(x), y: round(y), z: round(z) })
  const { x, y, z, w } = m.rotation
  const unit = (v: number) => Math.round(v * 100000) / 100000
  return {
    ...tip,
    motion: {
      origin: m.origin,
      center: vector(m.center),
      velocity: vector(m.velocity),
      spin: vector(m.spin),
      rotation: { x: unit(x), y: unit(y), z: unit(z), w: unit(w) },
    },
  }
}
// During rollout a room may omit section motion, drops or powers.
// Both versions still require the exact same map.
const cityLayout = [parts.length, ...buildings.map((b) => b.floors)].join('/')
export const layout = 'v3/' + cityLayout
export function compatibleLayout(value?: string) {
  return value === layout || value === 'v2/' + cityLayout
}
export type Packet = {
  you?: number
  layout?: string
  weaponCount?: number
  drops?: SceneState['drops']
  powers?: SceneState['powers']
  nuke?: SceneState['nuke']
  marshalNuke?: SceneState['marshalNuke']
  clouds?: SceneState['clouds']
  now: number
  eliminations: Elimination[]
  create: Schema[]
  update: Row[]
  gone: number[]
  effects: Effect[]
  falling?: [number, number][]
  toppling?: FallingSpan[]
  rising?: [number, number][]
  covers?: number[]
  removed?: number[]
  broken?: number[]
  restored?: number[]
  earth?: number[]
  volcanoes?: Volcano[]
  water?: number[]
  transit?: number[]
  bridges?: [id: number, until: number, x: number, z: number][]
  earthRiseAt: number
  derailed: boolean
}

export class Encoder {
  private cache = new Map<number, string>()
  private skins = new Map<number, number>()
  removed = new Set<number>()
  cloudKey = ''
  drops = ''
  volcanoes = ''
  wasFalling = false
  transitRevision = -1
  snapshot(sim: Simulation, full: boolean): Packet {
    const packet: Packet = {
      create: [],
      now: sim.now,
      earthRiseAt: sim.earthRiseAt,
      eliminations: sim.eliminations.splice(0),
      marshalNuke: sim.marshalNuke && { ...sim.marshalNuke },
      nuke: sim.nuke && { ...sim.nuke },
      update: [],
      gone: [],
      effects: sim.effects.splice(0, 128),
      derailed: !!sim.derailed,
    }
    if (full) {
      packet.layout = layout
      packet.weaponCount = weapons.length
    }
    // Tokens are stationary between changes to their supports. Send an empty
    // list once on the last pickup. Active effects can move every snapshot.
    const drops = JSON.stringify(sim.drops)
    if (full || drops !== this.drops) packet.drops = sim.drops.map((d) => ({ ...d }))
    this.drops = drops
    // The cone, streams and ballistic arcs all advance on room time. Only
    // send changes to the list of eruptions or flying balls.
    const volcanoes = JSON.stringify(sim.earth.volcanoes)
    if (full || volcanoes !== this.volcanoes) packet.volcanoes = structuredClone(sim.earth.volcanoes)
    this.volcanoes = volcanoes
    if (sim.powers.length)
      packet.powers = sim.powers.map(({ kind, owner, target, until, robot, beam }) => ({
        kind,
        owner,
        target,
        until,
        beam: beam && beam.until > sim.now ? beam : undefined,
        robot: robot && { id: robot.id, aim: robot.aim },
      }))
    const clouds = sim.clouds.map(cloudKey).join(',')
    if (full || clouds !== this.cloudKey) packet.clouds = sim.clouds.slice()
    this.cloudKey = clouds
    if (sim.falling.size || this.wasFalling || full) {
      // Share each transform across its surviving panels, including on mid-fall joins.
      packet.falling = []
      const groups = new Map<Topple, FallingSpan>()
      for (const [id, d] of sim.falling) {
        const tip = sim.toppling.get(id)
        if (!tip) packet.falling.push([id, round(d)])
        else {
          const group = groups.get(tip)
          if (group) group.ids.push(id)
          else groups.set(tip, { tip: snapshotTip(tip), drop: round(d), ids: [id] })
        }
      }
      if (groups.size) packet.toppling = [...groups.values()]
    }
    this.wasFalling = sim.falling.size > 0
    if (sim.covers.length) packet.covers = sim.covers.slice()
    if (sim.rising.size) packet.rising = Array.from(sim.rising, ([id, box]) => [id, round(box.y + box.h / 2)])
    for (const b of sim.bodies.values()) {
      // A pickup disappears from the scene once. If it respawns, the cache
      // miss sends a fresh create row with its original ID.
      if (ballHolding(sim, b)) {
        if (this.cache.delete(b.id)) packet.gone.push(b.id)
        continue
      }
      const r = row(b)
      const key = r.join('/')
      // A skin change only needs a new create row. Keep the cached motion
      // row so a concurrent disconnect still sends the player's removal.
      if (full || !this.cache.has(b.id) || (b.kind === 'player' && this.skins.get(b.id) !== b.style)) {
        packet.create.push([b.id, b.kind, b.w, b.h, b.d, b.style, b.source, b.name])
        if (b.kind === 'player') this.skins.set(b.id, b.style)
      }
      if (full || this.cache.get(b.id) !== key) packet.update.push(r)
      this.cache.set(b.id, key)
    }
    for (const id of this.cache.keys())
      if (!sim.bodies.has(id)) {
        packet.gone.push(id)
        this.cache.delete(id)
        this.skins.delete(id)
      }
    // A ball can break panels every tick. Send just the changes between
    // full snapshots, including repairs even when the total stays constant.
    if (full) {
      packet.removed = [...sim.removed.keys()]
      this.removed = new Set(packet.removed)
    } else {
      for (const id of sim.removed.keys())
        if (!this.removed.has(id)) {
          this.removed.add(id)
          ;(packet.broken ??= []).push(id)
        }
      for (const id of this.removed)
        if (!sim.removed.has(id)) {
          this.removed.delete(id)
          ;(packet.restored ??= []).push(id)
        }
    }
    const { transit } = sim.earth
    if (full || this.transitRevision !== transit.revision) {
      packet.transit = [...transit.broken.keys()]
      // The impact and deadline let late joiners replay a collapse at its
      // current phase without streaming every fragment on every frame.
      for (const [id, { until, impact }] of transit.broken)
        if (impact) (packet.bridges ??= []).push([id, until, round(impact.x), round(impact.z)])
      this.transitRevision = transit.revision
    }
    if (full || sim.earth.changed.size) {
      packet.water = []
      packet.earth = sim.earth.encode(full ? undefined : sim.earth.changed, packet.water)
      sim.earth.changed.clear()
    }
    return packet
  }
}
export function decode(s: SceneState, packet: Packet) {
  for (const [id, kind, w, h, d, style, source, name] of packet.create) {
    if (kind === 'block' && !parts[source]) continue
    const existing = s.bodies.get(id)
    if (existing && kind === 'player') existing.style = style
    if (!existing) s.bodies.set(id, { ...body(id, kind, 0, 0, 0, w, h, d, style), source, name })
  }
  for (const row of packet.update) {
    const b = s.bodies.get(row[0])
    if (b) {
      fields.forEach((k, j) => {
        if (k === 'grounded' || k === 'boosting') b[k] = !!row[j + 1]
        else b[k] = row[j + 1]
      })
      const extra = fields.length + 1
      if (b.kind === 'player') {
        const [kills, readyAt, flight] = row.slice(extra)
        const breathing = row[extra + 3] === BREATH
        b.drownAt = breathing ? row[extra + 4] : 0
        const [part, ...attachment] = row.slice(extra + (breathing ? 5 : 3))
        b.environmentDeath = part === EARTH ? 'earth' : part === LAVA ? 'lava' : undefined
        b.kills = kills
        b.grappleReadyAt = readyAt ?? 0
        b.grappleFlight = !!flight
        b.hook = b.grind = undefined
        b.airTime = part === AIRBORNE ? attachment[0] : 0
        b.netUntil = part === NETTED ? attachment[0] : undefined
        if (part === RAIL) {
          const [distance, direction, side] = attachment
          b.grind = { distance, direction, side }
        } else if (part === ZIPLINE || part === cloudPart || part >= 0) {
          const [x, y, z, length] = attachment
          b.hook =
            part === ZIPLINE ? { kind: 'zipline', x, y, z, length } : { kind: 'edge', part, x, y, z, length }
        }
      }
      if (b.kind === 'npc') {
        b.aggressor = row[extra]
        b.swing = row[extra + 1]
      }
      if (b.kind === 'car') b.h = row[extra]
      if (b.kind === 'ball') {
        b.w = b.h = b.d = row[extra]
        b.pieceCount = row[extra + 1]
      }
    }
  }
  for (const id of packet.gone) s.bodies.delete(id)
  if (packet.drops) s.drops = packet.drops
  s.powers = packet.powers
  s.nuke = packet.nuke
  s.marshalNuke = packet.marshalNuke
  if (packet.clouds) s.clouds = packet.clouds
  if (packet.falling) {
    s.falling = new Map(packet.falling.filter(([id]) => parts[id]))
    s.toppling = new Map()
    for (const { tip, drop, ids } of packet.toppling ?? [])
      for (const id of ids)
        if (parts[id]?.building >= 0) {
          s.falling.set(id, drop)
          s.toppling.set(id, tip)
        }
  }
  if (packet.removed) s.removed = new Map(packet.removed.filter((id) => parts[id]).map((v) => [v, 1]))
  if (packet.broken) for (const id of packet.broken) if (parts[id]) s.removed.set(id, 1)
  if (packet.restored) for (const id of packet.restored) s.removed.delete(id)
  s.covers = packet.covers?.filter((id) => buildings[id])
  if (packet.rising || s.rising?.size) {
    s.rising = new Map()
    for (const [id, top] of packet.rising ?? []) if (buildings[id]) s.rising.set(id, risingBox(id, top))
  }
  if (packet.layout || s.earthRiseAt !== packet.earthRiseAt) {
    const old = s.earth
    s.earth = new Earth()
    if (!packet.layout) {
      s.earth.transit = old.transit
      s.earth.volcanoes = old.volcanoes
    }
  }
  if (packet.volcanoes) s.earth.volcanoes = packet.volcanoes
  if (packet.transit) {
    const { transit } = s.earth
    transit.broken.clear()
    for (const id of packet.transit) transit.broken.set(id, { until: Infinity, owner: 0 })
    for (const [id, until, x, z] of packet.bridges ?? [])
      transit.broken.set(id, { until, owner: 0, impact: { x, z } })
    transit.revision++
  }
  s.earthRiseAt = packet.earthRiseAt
  s.earth.now = packet.now
  s.earth.lift = earthLift(packet.now, packet.earthRiseAt)
  if (packet.earth) s.earth.apply(packet.earth, packet.water)
}
