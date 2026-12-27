import { checkForUpdate, clientVersion } from './version.ts'
import { arrangePieces } from '../shared/gravity.ts'
import { advanceDrop } from '../shared/fall.ts'
import { contain } from '../shared/physics.ts'
import { Simulation } from '../shared/simulation.ts'
import { angle, dist, mix } from '../shared/math.ts'
import { decode, layout, type Packet } from '../shared/wire.ts'
import {
  displayName,
  STEP,
  NUKE_BLAST,
  skinTones,
  type Elimination,
  type SceneState,
  type Effect,
  type Input,
} from '../shared/state.ts'

const empty = (): SceneState => ({ bodies: new Map(), craters: [], removed: new Map() })
const url = new URL(location.href)
export const room =
  url.searchParams
    .get('room')
    ?.trim()
    .toLowerCase()
    .match(/^[a-z0-9-]{1,32}$/)?.[0] || 'ocean'
export let nickname = localStorage.getItem('name') || ''
export function saveNickname(name: string) {
  nickname = displayName(name)
  localStorage.setItem('name', nickname)
}

const tone = Number(localStorage.getItem('tone') ?? Math.floor(Math.random() * skinTones.length))
export class Connection {
  target = empty()
  scene = empty()
  effects: Effect[] = []
  eliminations: Elimination[] = []
  clockOffset = 0
  socket?: WebSocket
  local?: Simulation
  id = 0
  derailed = false
  status = 'Connecting'
  lastSend = 0
  lastInput?: Input
  elapsed = 0
  lastPacket = 0
  outdated = false
  private pendingCheck?: Promise<void>
  private requireUpdate() {
    this.outdated = true
    this.socket?.close()
    this.socket = undefined
    this.local = undefined
  }
  private checkVersion() {
    if (!import.meta.env.PROD || this.outdated) return
    return (this.pendingCheck ??= checkForUpdate().then((changed) => {
      this.pendingCheck = undefined
      if (changed) this.requireUpdate()
    }))
  }
  watchVersion() {
    if (!import.meta.env.PROD) return
    const check = () => {
      if (!document.hidden) void this.checkVersion()
    }
    check()
    window.setInterval(check, 15000)
    window.addEventListener('online', check)
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    document.addEventListener('visibilitychange', check)
  }
  async start() {
    if (room === 'solo') await this.checkVersion()
    if (this.outdated) return
    if (!nickname) nickname = 'Guest'
    if (room === 'solo') this.offline()
    else this.connect()
  }
  offline() {
    this.socket?.close()
    const sim = (this.local = new Simulation())
    this.id = sim.join(nickname, tone)
    this.target = sim
    this.scene = empty()
    this.status = 'Solo'
  }
  connect() {
    const ws = (this.socket = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') +
        location.host +
        '/room/' +
        room +
        '?name=' +
        encodeURIComponent(nickname) +
        '&tone=' +
        tone +
        '&version=' +
        encodeURIComponent(clientVersion),
    ))
    // A slow initial snapshot should retry the same room, even on a first visit.
    // Use a fresh deadline on reconnect, when the previous avatar still exists.
    const watchdog = setTimeout(() => ws.close(), 12000)
    ws.onmessage = (e) => {
      if (this.local || ws !== this.socket || ws.readyState !== WebSocket.OPEN) return
      const data: Packet = JSON.parse(e.data)
      // The edge checks the asset manifest, but a room still running the
      // previous simulation could leave newer floors visible and intangible.
      // Retry the room before accepting any of its world state.
      if ((data.you || data.layout !== undefined) && data.layout !== layout) return ws.close()
      if (data.you) {
        clearTimeout(watchdog)
        this.id = data.you
        this.effects.length = 0
        this.lastInput = undefined
        this.target = empty()
        this.scene = empty()
        this.status = 'Online'
      }
      decode(this.target, data)
      this.lastPacket = performance.now()
      this.clockOffset = data.now - Date.now()
      if (!document.hidden) {
        this.eliminations.push(...data.eliminations)
        for (const e of data.effects)
          if (this.effects.length < 150 || e.scale === NUKE_BLAST) this.effects.push(e)
      }
      this.derailed = data.derailed
    }
    ws.onclose = (e) => {
      clearTimeout(watchdog)
      if (this.local || ws !== this.socket) return
      if (e.code === 4002) return this.requireUpdate()
      this.status = e.code === 4001 ? 'Room full' : 'Reconnecting'
      setTimeout(
        async () => {
          if (this.local || ws !== this.socket) return
          await this.checkVersion()
          if (!this.local && ws === this.socket) this.connect()
        },
        e.code === 4001 ? 5000 : 1700,
      )
    }
  }
  send(i: Input) {
    if (this.local) this.local.input(this.id, { ...i })
    else {
      if (this.socket?.readyState !== WebSocket.OPEN || this.status !== 'Online') return
      const last = this.lastInput
      const now = performance.now()
      if (last && now - this.lastSend < 2000 && !i.jump && !i.use && !i.drop && !i.respawn && !i.detonate) {
        let changed = false
        for (const key in i) {
          const field = key as keyof Input
          if (last[field] !== i[field]) {
            changed = true
            break
          }
        }
        if (!changed) return
      }
      this.socket.send(JSON.stringify(i))
      this.lastSend = now
      this.lastInput = { ...i }
    }
    i.use = i.jump = i.drop = i.respawn = i.detonate = false
  }
  frame(dt: number, i: Input) {
    if (this.local) {
      this.send(i)
      this.elapsed += dt
      while (this.elapsed >= STEP) {
        this.local.step(STEP, Date.now())
        this.elapsed -= STEP
      }
      this.derailed = !!this.local.derailed
      this.effects.push(...this.local.effects.splice(0))
      this.eliminations.push(...this.local.eliminations.splice(0))
    } else {
      // Direction changes should reach the next physics tick. Keep ordinary
      // look updates at the existing cadence and below the room message limit.
      const last = this.lastInput
      const steering =
        !last ||
        i.move !== last.move ||
        i.strafe !== last.strafe ||
        i.brake !== last.brake ||
        i.sprint !== last.sprint ||
        i.fire !== last.fire ||
        i.weapon !== last.weapon
      if (performance.now() - this.lastSend >= (steering ? STEP * 1000 : 60)) this.send(i)
    }
    const scene = this.scene,
      src = this.target
    scene.nuke = src.nuke
    scene.marshalNuke = src.marshalNuke
    scene.clouds = src.clouds
    scene.removed = src.removed
    scene.toppling = src.toppling
    scene.covers = src.covers
    scene.craters = src.craters
    // Advance between fixed simulation ticks as well as between network packets.
    const lead = this.local ? this.elapsed : Math.min(0.085, (performance.now() - this.lastPacket) * 0.001)
    if (src.falling?.size) {
      scene.falling = new Map()
      for (const [id, drop] of src.falling) scene.falling.set(id, advanceDrop(drop, lead))
    } else scene.falling = undefined
    const localBlend = 1 - Math.exp(-dt * 28)
    const remoteBlend = 1 - Math.exp(-dt * 20)
    // Blend the roof with its passengers between server snapshots.
    if (src.rising?.size || scene.rising?.size) {
      const previous = scene.rising
      scene.rising = new Map()
      for (const [id, box] of src.rising ?? []) {
        const old = previous?.get(id)
        scene.rising.set(
          id,
          old ? { ...box, y: mix(old.y, box.y, localBlend), h: mix(old.h, box.h, localBlend) } : box,
        )
      }
    }
    for (const [id, b] of src.bodies) {
      const old = scene.bodies.get(id)
      if (!old || dist(b, old) > 7 + Math.hypot(b.vx, b.vz) * 0.07) {
        scene.bodies.set(id, { ...b })
        continue
      }
      const f = id === this.id || id === src.bodies.get(this.id)?.ride ? localBlend : remoteBlend
      const x = mix(old.x, b.x + b.vx * lead, f),
        y = mix(old.y, b.y + b.vy * lead, f),
        z = mix(old.z, b.z + b.vz * lead, f)
      const yaw = angle(old.yaw, b.yaw, f)
      const pitch = b.pieces
        ? mix(old.pitch, b.pitch - (Math.hypot(b.vx, b.vz) * lead * 2) / b.w, f)
        : b.pitch
      Object.assign(old, b, { x, y, z, yaw, pitch })
      // Network prediction can otherwise send the ball past the cliff before
      // the first snapshot with the reflected velocity arrives.
      if (b.pieces && !b.holder) contain(old)
    }
    for (const id of scene.bodies.keys()) if (!src.bodies.has(id)) scene.bodies.delete(id)
    for (const b of scene.bodies.values()) if (b.pieces) arrangePieces(scene, b)
    return scene.bodies.get(this.id)
  }
}
