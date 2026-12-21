import { createServer } from 'node:http'
import { createServer as vite } from 'vite'
import { WebSocketServer } from 'ws'
import { Session, roomURL } from './session.ts'
const sessions = new Map<string, Session>()
const server = createServer()
// Keep Vite on the game port so the dev client doesn't retry an absent socket while playing.
const app = await vite({ server: { middlewareMode: true, hmr: { server, path: '/__vite' } }, appType: 'spa' })
server.on('request', app.middlewares)
const ws = new WebSocketServer({ noServer: true, maxPayload: 2048 })
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url!, 'http://localhost'),
    key = roomURL(url)
  if (!key) {
    if (url.pathname === '/__vite') return
    socket.destroy()
    return
  }
  ws.handleUpgrade(req, socket, head, (client) => {
    let room = sessions.get(key)
    if (!room) {
      room = new Session()
      sessions.set(key, room)
    }
    client.on('message', (data) => room.receive(client, data.toString()))
    client.on('close', () => room.leave(client))
    client.on('error', () => room.leave(client))
    room.join(client, url)
  })
})
server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log('Haven server ready'))
