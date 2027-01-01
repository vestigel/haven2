import { validSkin } from '../src/shared/skins.ts'
import { Simulation, type Save } from '../src/shared/simulation.ts'
import { dist, position, type Point } from '../src/shared/math.ts'
import { emptyTotals, type Totals } from '../src/shared/stats.ts'
import type { Browser, Profile, PlayerStore } from './players.ts'
import { Encoder } from '../src/shared/wire.ts'
import { displayName, MAX_PLAYERS, parseInput, STEP } from '../src/shared/state.ts'

export interface Peer {
  send(value: string): void
  close(code: number, reason: string): void
}
type Play = { lastSkinChange?: number; profile: Profile; totals: Totals; since: number; tabs: number }
type Player = { id: number; last: number; count: number; play: Play; previous: Point; ride: number }

export class Session {
  sim: Simulation
  peers = new Map<Peer, Player>()
  private plays = new Map<string, Play>()
  private store: PlayerStore
  encoder = new Encoder()
  timer?: ReturnType<typeof setInterval>
  tick = 0
  checkpoint = Date.now()
  persist: (save: Save) => void
  constructor(store: PlayerStore, persist: (save: Save) => void = () => {}, save?: Save) {
    this.store = store
    this.persist = persist
    this.sim = new Simulation(Date.now(), save)
  }
  private flush(play: Play, now: number) {
    const { profile, totals } = play
    if (play.tabs) totals.playMs += Math.max(0, now - play.since)
    play.since = now
    try {
      this.store.save(profile, totals, now)
    } catch {
      // Keep the unsaved delta for the next checkpoint without stopping the city.
      console.error('Unable to save player statistics')
      return false
    }
    // All connected tabs contribute to the same counters and wall clock.
    Object.assign(totals, emptyTotals())
    return true
  }
  join(socket: Peer, url: URL, browser?: Browser) {
    if (!browser) {
      socket.close(4003, 'Cookies required')
      return
    }
    if (this.peers.size >= MAX_PLAYERS) {
      socket.close(4001, 'Room full')
      return
    }
    const name = displayName(url.searchParams.get('name') ?? '')
    const now = Date.now()
    const profile = { ...browser, name }
    const play = this.plays.get(browser.key) ?? { profile, totals: emptyTotals(), since: now, tabs: 0 }
    play.profile = profile
    if (!this.flush(play, now)) {
      socket.close(1013, 'Player database unavailable')
      return
    }
    let style: number
    try {
      style = this.store.skin(browser.key)
    } catch {
      socket.close(1013, 'Player database unavailable')
      return
    }
    play.tabs++
    this.plays.set(browser.key, play)
    const id = this.sim.join(name, play.totals, style)
    const previous = position(this.sim.bodies.get(id)!)
    this.peers.set(socket, { id, last: now, count: 0, play, previous, ride: 0 })
    this.sim.now = now
    this.sim.restore()
    this.broadcast(true, socket)
    if (this.peers.size) this.timer ??= setInterval(() => this.advance(), STEP * 1000)
  }
  advance() {
    const now = Date.now()
    this.sim.step(STEP, now)
    for (const peer of this.peers.values()) {
      const p = this.sim.bodies.get(peer.id)!
      const distance = dist(p, peer.previous)
      // Skip boarding, dismounting, respawns and train resets. Even the fastest car
      // travels much less than eight meters in one physics tick.
      if (p.hp && p.ride === peer.ride && distance < 8) peer.play.totals.meters += distance
      peer.previous.x = p.x
      peer.previous.y = p.y
      peer.previous.z = p.z
      peer.ride = p.ride
    }
    this.tick++
    if (this.tick % 2 === 0) this.broadcast(false)
    if (this.tick % 30 === 0)
      for (const [socket, peer] of this.peers) {
        peer.count = 0
        if (now - peer.last > 45000) {
          this.leave(socket)
          socket.close(4000, 'Inactive')
        }
      }
    if (now - this.checkpoint >= 60000) {
      for (const play of this.plays.values()) if (play.tabs) this.flush(play, now)
      this.persist(this.sim.save())
      this.checkpoint = now
    }
  }
  broadcast(full: boolean, joiner?: Peer) {
    const packet = this.encoder.snapshot(this.sim, full)
    const data = JSON.stringify(packet)
    for (const [socket, { id }] of this.peers) {
      try {
        socket.send(socket === joiner ? JSON.stringify({ ...packet, you: id }) : data)
      } catch {
        this.leave(socket)
      }
    }
  }
  receive(socket: Peer, text: string) {
    const p = this.peers.get(socket)
    if (!p || ++p.count > 55 || text.length > 512) return
    try {
      const message = JSON.parse(text)
      if (message?.type === 'skin') {
        const { play } = p
        const now = Date.now()
        if (!validSkin(message.style) || now - (play.lastSkinChange ?? -Infinity) < 500) return
        play.lastSkinChange = now
        this.store.setSkin(play.profile.key, message.style)
        for (const peer of this.peers.values()) {
          if (peer.play !== play) continue
          this.sim.bodies.get(peer.id)!.style = message.style
        }
        return
      }
      const input = parseInput(message)
      if (input) {
        p.last = Date.now()
        this.sim.input(p.id, input)
      }
    } catch {
      /* Ignore malformed frames */
    }
  }
  leave(socket: Peer) {
    const p = this.peers.get(socket)
    if (!p) return
    this.sim.leave(p.id)
    this.peers.delete(socket)
    const play = p.play
    const saved = this.flush(play, Date.now())
    if (--play.tabs === 0) {
      const key = play.profile.key
      if (saved) this.plays.delete(key)
      else {
        // Retry a failed final write once. A reconnect will already have flushed
        // this delta, and time spent disconnected must never be charged.
        setTimeout(() => {
          if (play.tabs || this.plays.get(key) !== play) return
          this.flush(play, play.since)
          this.plays.delete(key)
        }, 1000)
      }
    }
    if (this.peers.size === 0) {
      clearInterval(this.timer)
      this.timer = undefined
      this.persist(this.sim.save())
    }
  }
}
