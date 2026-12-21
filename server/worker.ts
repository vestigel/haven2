import { DurableObject } from 'cloudflare:workers'
import { Session, roomURL } from './session.ts'
import type { Save } from '../src/shared/simulation.ts'
type Env = { ROOMS: DurableObjectNamespace<CityRoom> }
export class CityRoom extends DurableObject<Env> {
  session!: Session
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.blockConcurrencyWhile(async () => {
      const save = await ctx.storage.get<Save>('city')
      this.session = new Session((data) => ctx.waitUntil(ctx.storage.put('city', data)), save)
    })
  }
  async fetch(request: Request) {
    const pair = new WebSocketPair(),
      socket = pair[1]
    socket.accept()
    socket.addEventListener('message', (e) => {
      if (typeof e.data === 'string') this.session.receive(socket, e.data)
    })
    socket.addEventListener('close', () => {
      this.session.leave(socket)
      socket.close()
    })
    socket.addEventListener('error', () => this.session.leave(socket))
    this.session.join(socket, new URL(request.url))
    return new Response(null, { status: 101, webSocket: pair[0] })
  }
}
export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url),
      key = roomURL(url)
    if (!key || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response('Expected a room WebSocket', { status: 400 })
    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin) return new Response('Origin mismatch', { status: 403 })
    return env.ROOMS.getByName(key).fetch(request)
  },
} satisfies ExportedHandler<Env>
