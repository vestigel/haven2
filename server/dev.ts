import { mkdirSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { createServer as vite } from 'vite'
import { WebSocketServer } from 'ws'
import { ROOM_PATH } from '../src/shared/state.ts'
import { adminPage } from './admin.ts'
import { identify, playerCookie } from './identity.ts'
import { PlayerStore } from './players.ts'
import { Session } from './session.ts'

mkdirSync('.cache', { recursive: true, mode: 0o700 })
const db = new DatabaseSync('.cache/haven.sqlite')
const store = new PlayerStore((sql, ...args) => db.prepare(sql).all(...args))
const room = new Session(store)
const server = createServer()
function requestURL(req: IncomingMessage) {
  try {
    return new URL(req.url!, 'http://' + req.headers.host)
  } catch {
    return undefined
  }
}
// Keep Vite on the game port so the dev client doesn't retry an absent socket while playing.
const app = await vite({ server: { middlewareMode: true, hmr: { server, path: '/__vite' } }, appType: 'spa' })
server.on('request', async (req, res) => {
  const url = requestURL(req)
  if (!url) return res.writeHead(400).end()
  let response: Response
  if (url.pathname === '/player')
    response = playerCookie(url, req.method!, req.headers.cookie ?? '', req.headers.origin)
  else if (url.pathname === '/admin' || url.pathname === '/admin/')
    response = await adminPage(
      url,
      req.headers.authorization ?? '',
      process.env.ADMIN_PASSWORD,
      (search, page) => store.page(search, page),
    )
  else return app.middlewares(req, res)
  response.headers.forEach((value, key) => res.setHeader(key, value))
  res.writeHead(response.status)
  res.end(await response.text())
})
const ws = new WebSocketServer({ noServer: true, maxPayload: 2048 })
server.on('upgrade', async (req, socket, head) => {
  const url = requestURL(req)
  if (!url) return socket.destroy()
  if (url.pathname === '/__vite') return
  if (url.pathname !== ROOM_PATH || (req.headers.origin && req.headers.origin !== url.origin)) {
    socket.destroy()
    return
  }
  const browser = await identify(
    url,
    req.headers.cookie ?? '',
    req.socket.remoteAddress ?? '',
    '',
    req.headers['user-agent'] ?? '',
  )
  ws.handleUpgrade(req, socket, head, (client) => {
    client.on('message', (data) => room.receive(client, data.toString()))
    client.on('close', () => room.leave(client))
    client.on('error', () => room.leave(client))
    room.join(client, url, browser)
  })
})
server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log('Haven server ready'))

function shutdown() {
  for (const peer of room.peers.keys()) room.leave(peer)
  db.close()
  process.exit(0)
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
