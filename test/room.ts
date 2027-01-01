// Run against a running dev server or wrangler dev, e.g. node test/room.ts http://localhost:8787
import { Earth } from '../src/shared/earth.ts'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { focus } from '../src/shared/weapons.ts'
import { dist, position } from '../src/shared/math.ts'
import { nearby, parts } from '../src/shared/map.ts'
import { activeNet, netTarget } from '../src/shared/net.ts'
import { GRAPPLE, idle, NET_MISSILE, type SceneState } from '../src/shared/state.ts'
import { decode, type Packet } from '../src/shared/wire.ts'
const origin = process.argv[2] || 'http://localhost:3000'
const manifest = await fetch(new URL('/version.json', origin))
// Vite's development server has no production manifest.
const version = manifest.headers.get('content-type')?.includes('application/json')
  ? ((await manifest.json()) as { version: string }).version
  : 'dev'
async function until(cond: () => unknown, label: string) {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > 6000) throw new Error('Timed out waiting for ' + label)
    await delay(30)
  }
}
async function join(name: string, previous = '') {
  const player = await fetch(new URL('/player', origin), {
    method: 'POST',
    headers: { Origin: origin, Cookie: previous },
  })
  assert.equal(player.status, 204)
  const cookie = player.headers.get('set-cookie')!.split(';')[0]
  if (previous) assert.equal(cookie, previous)
  const url = new URL('/room/ocean', origin.replace('http', 'ws'))
  url.search = new URLSearchParams({ name, tone: '6', version }).toString()
  const ws = new WebSocket(url, { origin, headers: { Cookie: cookie } })
  const scene: SceneState = { bodies: new Map(), removed: new Map(), earth: new Earth() }
  let id = 0,
    weaponCount = 0
  ws.on('message', (frame) => {
    const p: Packet = JSON.parse(frame.toString())
    if (p.you) {
      id = p.you
      weaponCount = p.weaponCount ?? 0
    }
    decode(scene, p)
  })
  await until(() => id, 'initial world')
  return { id, scene, ws, cookie, weaponCount }
}
for (const path of ['/room/solo', '/room/custom']) {
  const socket = new WebSocket(origin.replace('http', 'ws') + path + '?version=' + version, { origin })
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => reject(new Error('Unexpected room ' + path)))
    socket.once('error', () => resolve())
  })
}

const admin = new URL('/admin/', origin)
const denied = await fetch(admin)
assert.ok(denied.status === 401 || denied.status === 404)
const a = await join('One'),
  b = await join('Two'),
  c = await join('Three')
try {
  const group = [a, b, c]
  assert.equal(new Set(group.map((v) => v.id)).size, 3)
  await until(
    () => group.every(({ scene }) => group.every(({ id }) => scene.bodies.has(id))),
    'three players in every snapshot',
  )
  assert.ok(a.scene.earthRiseAt)
  assert.ok(group.every(({ scene }) => scene.earthRiseAt === a.scene.earthRiseAt))
  // Exercise input validation and weapon replication across the socket. The
  // old room silently equipped the grapple when the browser requested seven.
  assert.ok(b.weaponCount >= NET_MISSILE)
  const shooter = b.scene.bodies.get(b.id)!
  const net = { ...idle(), weapon: NET_MISSILE, pitch: 1.1 }
  b.ws.send(JSON.stringify({ ...idle(), weapon: GRAPPLE }))
  await until(() => shooter.weapon === GRAPPLE, 'grapple equipped')
  b.ws.send(JSON.stringify(net))
  await until(() => group.every(({ scene }) => scene.bodies.get(b.id)?.weapon === NET_MISSILE), 'slot seven')

  // A normal jump leaves only a few frames between lock and landing.
  // Grapple upward so the target stays in flight across network snapshots.
  const start = position(c.scene.bodies.get(c.id)!)
  c.ws.send(JSON.stringify({ ...idle(), weapon: GRAPPLE, pitch: 1.35, fire: true }))
  await until(
    () => group.every(({ scene }) => dist(start, scene.bodies.get(c.id)!) > 0.5),
    'third player movement on all clients',
  )
  await until(() => netTarget(b.scene, shooter, net)?.id === c.id, 'airborne net target')
  b.ws.send(JSON.stringify({ ...net, fire: true }))
  b.ws.send(JSON.stringify(net))
  await until(() => activeNet(a.scene, b.id)?.target === c.id, 'net rocket on another client')
  const launch = position(activeNet(a.scene, b.id)!)
  await until(() => {
    const missile = activeNet(a.scene, b.id)
    return missile && dist(missile, launch) > 3
  }, 'visible rocket travel before capture')
  assert.equal(a.scene.bodies.get(c.id)?.netUntil, undefined)
  assert.ok(!a.scene.bodies.get(b.id)?.hook)
  c.ws.close()
  await until(() => !a.scene.bodies.has(c.id) && !b.scene.bodies.has(c.id), 'third player departure')
  await until(() => !activeNet(a.scene, b.id), 'net rocket cleared on target departure')
  const peer = b.scene.bodies.get(a.id)!
  assert.equal(peer.name, 'One')
  assert.equal(peer.style, 0, 'legacy tone parameters are ignored')
  // Find a sidewalk next to a wall
  // and turn to pull it clear, using only the view replicated to the second client.
  const other = b.scene.bodies.get(b.id)!
  const grab = { ...idle(), weapon: 4, yaw: Math.PI / 2, pitch: -0.05 }
  async function respawn() {
    const initial = position(peer)
    a.ws.send(JSON.stringify({ ...idle(), respawn: true }))
    await until(() => dist(initial, peer) > 30, 'new spawn replicated')
  }
  for (let i = 0; i < 50; i++) {
    grab.yaw = peer.x % 53 === -10 ? -Math.PI / 2 : Math.PI / 2
    const { part } = focus(b.scene, peer, grab, 28)
    // The four-metre panel also needs space to clear lamps and palms as it turns.
    const blocked = [...nearby(peer.x, peer.z, 8)].some(
      (q) => q.building < 0 && Math.abs(q.z - peer.z) < 5 + q.d / 2,
    )
    if (
      !blocked &&
      part?.kind === 'wall' &&
      part.side % 2 &&
      Math.abs(part.x - peer.x) > 4 &&
      dist(other, peer) > 30
    )
      break
    await respawn()
  }
  // Tap once. Holding fire while waiting for the observer can gather a ball.
  a.ws.send(JSON.stringify({ ...grab, fire: true }))
  a.ws.send(JSON.stringify(grab))
  await until(() => peer.held && b.scene.removed.size, 'gravity gun and destruction replicated')
  grab.yaw *= -1
  a.ws.send(JSON.stringify(grab))
  const panel = b.scene.bodies.get(peer.held)!
  assert.equal(panel.kind, 'block')
  assert.equal(parts[panel.source].kind, 'wall')
  await until(() => Math.abs(panel.x - parts[panel.source].x) > 7, 'wall pulled clear on second client')
  a.ws.send(JSON.stringify({ ...idle(), use: true }))
  await until(() => !peer.held, 'block release')
  const initial = position(peer)
  // Walk along the sidewalk instead of into the dropped panel.
  a.ws.send(JSON.stringify({ ...idle(), yaw: 0, move: 1 }))
  await until(() => dist(initial, peer) > 1, 'movement replicated')
  a.ws.send(JSON.stringify(idle()))
  await delay(360)
  a.ws.send(JSON.stringify({ ...idle(), weapon: 3, fire: true, yaw: grab.yaw }))
  a.ws.send(JSON.stringify({ ...idle(), weapon: 3, yaw: grab.yaw }))
  const armed = () => [...b.scene.bodies.values()].find((d) => d.kind === 'bomb' && d.owner === a.id)
  await until(armed, 'remote bomb replicated')
  b.ws.send(JSON.stringify({ ...idle(), detonate: true }))
  await delay(2300)
  assert.ok(armed(), 'another player and the old fuse cannot trigger the bomb')
  a.ws.send(JSON.stringify({ ...idle(), detonate: true }))
  await until(() => !armed(), 'owner detonation replicated')
  // Launch from a clear spawn. A drone beside the dropped wall or blast
  // debris can collide and disappear before the first replicated frame.
  await respawn()
  a.ws.send(JSON.stringify({ ...idle(), weapon: 5, fire: true, yaw: Math.PI }))
  await until(
    () =>
      [...b.scene.bodies.values()].some((d) => d.kind === 'drone' && d.owner === a.id && d.target === b.id),
    'drone owner and opponent replicated',
  )
  a.ws.close()
  await until(() => !b.scene.bodies.has(a.id), 'player departure')
  assert.ok(![...b.scene.bodies.values()].some((d) => d.kind === 'drone'))
  b.ws.close()
  await delay(350)
  const reconnect = await join('Renamed', c.cookie)
  assert.ok(reconnect.scene.removed.size > 0)
  reconnect.ws.close()
  if (process.env.ADMIN_PASSWORD && ['localhost', '127.0.0.1'].includes(admin.hostname)) {
    assert.equal(denied.status, 401)
    const response = await fetch(admin, {
      headers: { Authorization: 'Basic ' + btoa('admin:' + process.env.ADMIN_PASSWORD) },
    })
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.match(html, /<table>/)
    assert.match(html, /<bdi>Renamed<\/bdi>/)
    assert.doesNotMatch(html, /<bdi>Three<\/bdi>/)
    assert.ok(!html.includes(c.cookie.split('=')[1]))
  }
  console.log(
    'Verified three players, movement, Net Missle launch, gravity gun, shared wall damage, remote detonation, targeted drone, clean disconnect and persistence.',
  )
} finally {
  c.ws.close()
  a.ws.close()
  b.ws.close()
}
