import { body, type Body, type Effect, type SceneState } from './state.ts'
import type { Crater } from './map.ts'
import type { Simulation } from './simulation.ts'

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
type Row = ReturnType<typeof row>
function row(b: Body) {
  return [b.id, ...fields.map((k) => round(Number(b[k])))]
}
type Schema = [number, Body['kind'], number, number, number, number, number, string]
export type Packet = {
  you?: number
  nuke?: SceneState['nuke']
  create: Schema[]
  update: Row[]
  gone: number[]
  effects: Effect[]
  falling?: [number, number][]
  removed?: number[]
  craters?: Crater[]
  derailed: boolean
}

export class Encoder {
  cache = new Map<number, string>()
  terrain = ''
  wasFalling = false
  snapshot(sim: Simulation, full: boolean): Packet {
    const packet: Packet = {
      create: [],
      nuke: sim.nuke && { ...sim.nuke },
      update: [],
      gone: [],
      effects: sim.effects.splice(0, 128),
      derailed: !!sim.derailed,
    }
    if (sim.falling.size || this.wasFalling || full)
      packet.falling = Array.from(sim.falling, ([id, d]) => [id, round(d)])
    this.wasFalling = sim.falling.size > 0
    for (const b of sim.bodies.values()) {
      const r = row(b),
        key = r.join('/')
      if (full || !this.cache.has(b.id))
        packet.create.push([b.id, b.kind, b.w, b.h, b.d, b.style, b.source, b.name])
      if (full || this.cache.get(b.id) !== key) packet.update.push(r)
      this.cache.set(b.id, key)
    }
    for (const id of this.cache.keys())
      if (!sim.bodies.has(id)) {
        packet.gone.push(id)
        this.cache.delete(id)
      }
    const terrain = [...sim.removed.keys()].join(',') + '|' + sim.craters.map((c) => c.until).join(',')
    if (full || terrain !== this.terrain) {
      packet.removed = [...sim.removed.keys()]
      packet.craters = sim.craters
      this.terrain = terrain
    }
    return packet
  }
}
export function decode(s: SceneState, packet: Packet) {
  for (const [id, kind, w, h, d, style, source, name] of packet.create) {
    if (!s.bodies.has(id)) s.bodies.set(id, { ...body(id, kind, 0, 0, 0, w, h, d, style), source, name })
  }
  for (const row of packet.update) {
    const b = s.bodies.get(row[0])
    if (b)
      fields.forEach((k, j) => {
        if (k === 'grounded' || k === 'boosting') b[k] = !!row[j + 1]
        else b[k] = row[j + 1]
      })
  }
  for (const id of packet.gone) s.bodies.delete(id)
  s.nuke = packet.nuke
  if (packet.falling) s.falling = new Map(packet.falling)
  if (packet.removed) s.removed = new Map(packet.removed.map((v) => [v, 1]))
  if (packet.craters) s.craters = packet.craters
}
