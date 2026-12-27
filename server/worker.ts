import { DurableObject } from 'cloudflare:workers'
import { adminPage } from './admin.ts'
import { identify, playerCookie } from './identity.ts'
import { PlayerStore } from './players.ts'
import { Session } from './session.ts'
import { ROOM, ROOM_PATH } from '../src/shared/state.ts'
import type { Save } from '../src/shared/simulation.ts'
type Env = { ADMIN_PASSWORD?: string; ASSETS: Fetcher; ROOMS: DurableObjectNamespace<CityRoom> }
export class CityRoom extends DurableObject<Env> {
  private session!: Session
  private store: PlayerStore
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.store = new PlayerStore((sql, ...args) => ctx.storage.sql.exec(sql, ...args).toArray())
    ctx.blockConcurrencyWhile(async () => {
      const save = await ctx.storage.get<Save>('city')
      this.session = new Session(this.store, (data) => ctx.waitUntil(ctx.storage.put('city', data)), save)
    })
  }
  listPlayers(search: string, page: number) {
    return this.store.page(search, page)
  }
  async fetch(request: Request) {
    const url = new URL(request.url)
    const browser = await identify(
      url,
      request.headers.get('Cookie') ?? '',
      request.headers.get('CF-Connecting-IP') ?? '',
      request.headers.get('X-Haven-Country') ?? '',
      request.headers.get('User-Agent') ?? '',
    )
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
    this.session.join(socket, url, browser)
    return new Response(null, { status: 101, webSocket: pair[0] })
  }
}
export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url)
    const origin = request.headers.get('Origin')
    if (url.pathname === '/player')
      return playerCookie(url, request.method, request.headers.get('Cookie') ?? '', origin)
    if (url.pathname === '/admin' || url.pathname === '/admin/')
      return adminPage(url, request.headers.get('Authorization') ?? '', env.ADMIN_PASSWORD, (search, page) =>
        env.ROOMS.getByName(ROOM).listPlayers(search, page),
      )
    if (url.pathname !== ROOM_PATH || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response('Expected a room WebSocket', { status: 400 })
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
    // Only the edge can supply geolocation. Overwrite any client-provided value.
    const upgrade = new Request(request)
    const country = request.cf?.country
    upgrade.headers.set('X-Haven-Country', typeof country === 'string' ? country : '')
    upgrade.headers.delete('Authorization')
    return env.ROOMS.getByName(ROOM).fetch(upgrade)
  },
} satisfies ExportedHandler<Env>
