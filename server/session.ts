import { Simulation, type Save } from '../src/shared/simulation.ts'
import { Encoder } from '../src/shared/wire.ts'
import { MAX_PLAYERS, parseInput, STEP } from '../src/shared/state.ts'

export interface Peer {
  send(value: string): void
  close(code: number, reason: string): void
}
export function roomURL(url: URL) {
  const match = url.pathname.match(/^\/room\/([a-z0-9-]{1,32})$/)
  return match?.[1]
}
export class Session {
  sim: Simulation
  peers = new Map<Peer, { id: number; last: number; count: number }>()
  encoder = new Encoder()
  timer?: ReturnType<typeof setInterval>
  tick = 0
  checkpoint = Date.now()
  persist: (save: Save) => void
  constructor(persist: (save: Save) => void = () => {}, save?: Save) {
    this.persist = persist
    this.sim = new Simulation(Date.now(), save)
  }
  join(socket: Peer, url: URL) {
    if (this.peers.size >= MAX_PLAYERS) {
      socket.close(4001, 'Room full')
      return
    }
    const name =
      (url.searchParams.get('name') || 'Guest')
        .replace(/[^A-Za-z0-9 _-]/g, '')
        .trim()
        .slice(0, 16) || 'Guest'
    const id = this.sim.join(name, Number(url.searchParams.get('tone') ?? -1))
    this.peers.set(socket, { id, last: Date.now(), count: 0 })
    this.sim.now = Date.now()
    this.sim.restore()
    this.broadcast(true, socket)
    this.timer ??= setInterval(() => this.advance(), STEP * 1000)
  }
  advance() {
    const now = Date.now()
    this.sim.step(STEP, now)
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
      const input = parseInput(JSON.parse(text))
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
    if (this.peers.size === 0) {
      clearInterval(this.timer)
      this.timer = undefined
      this.persist(this.sim.save())
    }
  }
}
