import { Earth } from '../shared/earth.ts'
import { checkForUpdate, clientVersion } from './version.ts'
import { predictFalls } from './falling.ts'
import { grind } from '../shared/grind.ts'
import { loop } from '../shared/map.ts'
import { contain } from '../shared/physics.ts'
import { angle, clamp, dist, mix } from '../shared/math.ts'
import { compatibleLayout, decode, type Packet } from '../shared/wire.ts'
import {
  displayName,
  GRAPPLE,
  ROOM_PATH,
  STEP,
  NUKE_BLAST,
  type Elimination,
  type SceneState,
  type Effect,
  type Input,
} from '../shared/state.ts'

const empty = (): SceneState => ({ bodies: new Map(), earth: new Earth(), removed: new Map() })
const url = new URL(location.href)
// Old invites, including local-world links, all lead to the shared city.
if (url.searchParams.has('room')) {
  url.searchParams.delete('room')
  history.replaceState(history.state, '', url)
}
export let nickname = localStorage.getItem('name') || ''
export function saveNickname(name: string) {
  nickname = displayName(name)
  localStorage.setItem('name', nickname)
}

export class Connection {
  target = empty()
  scene = empty()
  effects: Effect[] = []
  eliminations: Elimination[] = []
  clockOffset = 0
  private lift?: { start: number; heights: Map<number, number> }
  socket?: WebSocket
  id = 0
  derailed = false
  status = 'Connecting'
  lastSend = 0
  lastInput?: Input
  weaponCount = GRAPPLE
  lastPacket = 0
  outdated = false
  private pendingCheck?: Promise<void>
  private requireUpdate() {
    this.outdated = true
    this.socket?.close()
    this.socket = undefined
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
    if (this.outdated) return
    // Set the HttpOnly player cookie before the browser opens the WebSocket.
    try {
      const response = await fetch('/player', { method: 'POST', signal: AbortSignal.timeout(8000) })
      if (!response.ok) throw new Error('Player unavailable')
    } catch {
      this.status = 'Reconnecting'
      setTimeout(() => this.start(), 1700)
      return
    }
    if (!this.outdated) this.connect()
  }
  connect() {
    const ws = (this.socket = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') +
        location.host +
        ROOM_PATH +
        '?name=' +
        encodeURIComponent(nickname) +
        '&version=' +
        encodeURIComponent(clientVersion),
    ))
    // A slow initial snapshot should retry the same room, even on a first visit.
    // Use a fresh deadline on reconnect, when the previous avatar still exists.
    const watchdog = setTimeout(() => ws.close(), 12000)
    ws.onmessage = (e) => {
      if (ws !== this.socket || ws.readyState !== WebSocket.OPEN) return
      const data: Packet = JSON.parse(e.data)
      // Check every full snapshot, including those sent when another player joins.
      if ((data.you || data.layout !== undefined) && !compatibleLayout(data.layout)) return ws.close()
      if (data.you) {
        clearTimeout(watchdog)
        this.id = data.you
        // The city can still be running the six-slot build after the assets update.
        this.weaponCount = data.weaponCount ?? GRAPPLE
        this.effects.length = 0
        this.lastInput = undefined
        this.target = empty()
        this.scene = empty()
        this.lift = undefined
        this.status = 'Online'
      }
      decode(this.target, data)
      // The first seven-slot release predates weaponCount. Its selection echo
      // confirms support without ever sending a live trigger to a six-slot room.
      const equipped = this.target.bodies.get(this.id)?.weapon
      if (equipped && equipped > this.weaponCount) this.weaponCount = equipped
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
      if (ws !== this.socket) return
      if (e.code === 4002) return this.requireUpdate()
      if (e.code === 4003) {
        this.status = 'Enable cookies and reload to play'
        return
      }
      this.status = e.code === 4001 ? 'Room full' : 'Reconnecting'
      setTimeout(
        async () => {
          if (ws !== this.socket) return
          await this.checkVersion()
          if (ws === this.socket) await this.start()
        },
        e.code === 4001 ? 5000 : 1700,
      )
    }
  }
  send(i: Input) {
    if (this.socket?.readyState !== WebSocket.OPEN || this.status !== 'Online') return
    const input = i.weapon > this.weaponCount ? { ...i, fire: false } : i
    const last = this.lastInput
    const now = performance.now()
    if (last && now - this.lastSend < 2000 && !i.jump && !i.use && !i.respawn && !i.detonate) {
      let changed = false
      for (const key in i) {
        const field = key as keyof Input
        if (last[field] !== input[field]) {
          changed = true
          break
        }
      }
      if (!changed) return
    }
    this.socket.send(JSON.stringify(input))
    this.lastSend = now
    this.lastInput = { ...input }
    i.use = i.jump = i.respawn = i.detonate = false
  }
  frame(dt: number, i: Input) {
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
      i.targetId !== last.targetId ||
      i.weapon !== last.weapon
    if (performance.now() - this.lastSend >= (steering ? STEP * 1000 : 60)) this.send(i)
    const scene = this.scene,
      src = this.target
    scene.drops = src.drops
    const now = Date.now() + this.clockOffset
    scene.powers = src.powers?.filter((power) => !power.until || power.until > now)
    scene.nuke = src.nuke
    scene.marshalNuke = src.marshalNuke
    scene.clouds = src.clouds
    scene.removed = src.removed
    scene.covers = src.covers
    // The server resolves the entire rise at the deadline. Animate the last
    // open shafts and their passengers together, using that same room clock.
    if (scene.earthRiseAt && scene.earthRiseAt !== src.earthRiseAt && scene.earth.columns.size) {
      const heights = new Map<number, number>()
      for (const [id, old] of scene.bodies) {
        const next = src.bodies.get(id)
        if (
          next &&
          next.y > old.y + 0.1 &&
          old.y < 0 &&
          scene.earth.passage(old.x, old.z, old.y)?.ceiling === Infinity
        )
          heights.set(id, old.y)
      }
      this.lift = { start: scene.earthRiseAt, heights }
    }
    // New digging always takes precedence over the visual transition.
    if (this.lift && (src.earth.columns.size || now - this.lift.start >= 900)) this.lift = undefined
    scene.earthLift = this.lift ? clamp((now - this.lift.start) / 900, 0, 1) : 0
    if (!this.lift) scene.earth = src.earth
    scene.earth.now = now
    scene.earthRiseAt = src.earthRiseAt
    // Advance between fixed simulation ticks as well as between network packets.
    const lead = Math.min(0.085, (performance.now() - this.lastPacket) * 0.001)
    predictFalls(scene, src, lead)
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
      const start = this.lift?.heights.get(id)
      if (start !== undefined && old) {
        Object.assign(old, b, { y: mix(start, b.y, scene.earthLift) })
        continue
      }
      if (!old || dist(b, old) > 7 + Math.hypot(b.vx, b.vz) * 0.07) {
        scene.bodies.set(id, { ...b })
        continue
      }
      const f = id === this.id || id === src.bodies.get(this.id)?.ride ? localBlend : remoteBlend
      const yaw = angle(old.yaw, b.yaw, f)
      if (b.grind) {
        // Interpolate distance around the loop so both feet follow the curve.
        const gap = (old.grind?.distance ?? b.grind.distance) - b.grind.distance
        const distance = b.grind.distance + (gap - Math.round(gap / loop) * loop) * (1 - f)
        Object.assign(old, b, { yaw, grind: { ...b.grind, distance } })
        grind(old, lead * f, src.earth.transit)
        continue
      }
      const x = mix(old.x, b.x + b.vx * lead, f),
        y = mix(old.y, b.y + b.vy * lead, f),
        z = mix(old.z, b.z + b.vz * lead, f)
      const pitch =
        b.kind === 'ball' ? mix(old.pitch, b.pitch - (Math.hypot(b.vx, b.vz) * lead * 2) / b.w, f) : b.pitch
      Object.assign(old, b, { x, y, z, yaw, pitch })
      // Network prediction can otherwise send the ball past the cliff before
      // the first snapshot with the reflected velocity arrives.
      if (b.kind === 'ball' && !b.holder) contain(old)
    }
    for (const id of scene.bodies.keys()) if (!src.bodies.has(id)) scene.bodies.delete(id)
    return scene.bodies.get(this.id)
  }
}
