import { DurableObject } from 'cloudflare:workers'
import { Session, roomURL } from './session.ts'
import type { Save } from '../src/shared/simulation.ts'
type Env = { ASSETS: Fetcher; ROOMS: DurableObjectNamespace<CityRoom> }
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
    // Reject old tabs before they can join or send inputs, even if their
    // browser missed a manifest check during the rollout.
    const manifest = await env.ASSETS.fetch(new URL('/version.json', url))
    if (!manifest.ok) return new Response('Version unavailable', { status: 503 })
    const { version } = await manifest.json<{ version: string }>()
    if (!version || version !== url.searchParams.get('version')) {
      const pair = new WebSocketPair()
      pair[1].accept()
      pair[1].close(4002, 'Refresh to play')
      return new Response(null, { status: 101, webSocket: pair[0] })
    }
    return env.ROOMS.getByName(key).fetch(request)
  },
} satisfies ExportedHandler<Env>
