import { playerSkin, randomSkin, skinCount } from '../src/shared/skins.ts'
import { Earth } from '../src/shared/earth.ts'
import { decode } from '../src/shared/wire.ts'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { adminPage } from '../server/admin.ts'
import { identify, playerCookie } from '../server/identity.ts'
import { PAGE_SIZE, PlayerStore } from '../server/players.ts'
import { Session, type Peer } from '../server/session.ts'
import { buildingParts, ground } from '../src/shared/map.ts'
import { Simulation } from '../src/shared/simulation.ts'
import { BUILDING_RESET, idle, NUKE_BLAST, type SceneState } from '../src/shared/state.ts'
import { emptyTotals } from '../src/shared/stats.ts'
import { shoot } from '../src/shared/weapons.ts'

const profile = {
  key: 'private-browser-key',
  name: 'Kai',
  ip: '192.0.2.50',
  country: 'CA',
  device: 'Test <script>alert(1)</script>',
}

function database() {
  const db = new DatabaseSync(':memory:')
  return new PlayerStore((sql, ...args) => db.prepare(sql).all(...args))
}

test('the player cookie is persistent, host-only, opaque and required to join', async () => {
  const url = new URL('https://haven.example/player')
  const issue = (cookie = '') => playerCookie(url, 'POST', cookie, url.origin).headers.get('Set-Cookie')!
  const cookie = issue()
  assert.match(cookie, /^__Host-haven_player=/)
  assert.match(cookie, /Path=\/; Max-Age=31536000; HttpOnly; SameSite=Strict; Secure/)
  assert.equal(issue('other=ok; ' + cookie.split(';')[0]), cookie)
  assert.notEqual(issue(), cookie)
  const from = (cookie: string) => identify(url, cookie, profile.ip, profile.country, profile.device)
  const first = (await from(cookie))!
  assert.ok(first.key && !cookie.includes(first.key))
  assert.deepEqual(await from(cookie.split(';')[0]), first)
  assert.equal(await from('__Host-haven_player=bogus'), undefined)
  assert.equal(playerCookie(url, 'POST', '', 'https://other.example').status, 403)
  const store = database()
  const session = new Session(store)
  session.join({ send: () => assert.fail(), close: (code) => assert.equal(code, 4003) }, url)
  assert.equal(store.page('', 1).length, 0)
})

test('SQLite adds each delta once, keeps the latest details and pages by last play', () => {
  const store = database()
  const totals = emptyTotals()
  for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] = 1
  store.save(profile, totals, 1000)
  const latest = { ...profile, country: 'GB', ip: '::1', device: 'Phone', name: "O'Neil" }
  store.save(latest, { ...totals, depth: 0.25, meters: 4.5 }, 2000)
  const rows = store.page('', 1)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].name, latest.name)
  assert.equal(rows[0].ip, latest.ip)
  assert.equal(rows[0].country, latest.country)
  assert.equal(rows[0].device, latest.device)
  assert.equal(rows[0].lastPlayed, 2000)
  assert.ok(!JSON.stringify(rows).includes(profile.key))
  for (const key of Object.keys(totals) as (keyof typeof totals)[])
    assert.equal(rows[0][key], key === 'depth' ? 1.25 : key === 'meters' ? 5.5 : 2, key)
  for (let n = 0; n < PAGE_SIZE; n++) store.save({ ...profile, key: String(n) }, emptyTotals(), 3000 + n)
  assert.equal(store.page('', 1)[0].lastPlayed, 3000 + PAGE_SIZE - 1)
  assert.equal(store.page('', 2)[0].name, latest.name)
  assert.equal(store.page("o'neil", 1).length, 1)
  assert.equal(store.page("' OR 1=1 --", 1).length, 0)
})

test('only authorized admins can query the table, and stored text is escaped', async () => {
  const url = new URL('https://haven.example/admin/')
  const password = 'test-only'
  const auth = 'Basic ' + btoa('admin:' + password)
  const forbidden = () => assert.fail('private data read before authentication')
  assert.equal((await adminPage(url, auth, undefined, forbidden)).status, 404)
  assert.equal(
    (await adminPage(new URL('http://haven.example/admin/'), auth, password, forbidden)).status,
    404,
  )
  for (const value of ['', 'Basic !!!', 'Basic ' + btoa('admin:wrong'), 'Bearer ' + password]) {
    const response = await adminPage(url, value, password, forbidden)
    assert.equal(response.status, 401)
    assert.match(response.headers.get('WWW-Authenticate')!, /Basic/)
  }
  const store = database()
  store.save(profile, { ...emptyTotals(), playMs: 3661000 }, 1234)
  const response = await adminPage(url, auth, password, (q, n) => store.page(q, n))
  assert.equal(response.status, 200)
  assert.match(response.headers.get('Cache-Control')!, /no-store/)
  const html = await response.text()
  assert.match(html, /1:01:01/)
  assert.ok(html.includes(profile.ip))
  assert.ok(html.includes('&lt;script&gt;'))
  assert.ok(!html.includes(profile.key) && !html.includes('<script>'))
  url.searchParams.set('q', '"><img src=x>')
  assert.doesNotMatch(await (await adminPage(url, auth, password, () => [])).text(), /<img/)
})

test('same-cookie tabs share one clock, and checkpoints, disconnects and renames keep totals', (t) => {
  const store = database()
  let time = 100_000
  t.mock.method(Date, 'now', () => time)
  const session = new Session(store)
  const socket = (): Peer => ({
    send: (data) => assert.ok(!data.includes(profile.key) && !data.includes(profile.ip)),
    close: () => assert.fail(),
  })
  const first = socket(),
    second = socket()
  const url = new URL('https://haven.example/room/ocean?name=Kai')
  const row = () => store.page('', 1)[0]
  try {
    session.join(first, url, profile)
    session.receive(first, JSON.stringify({ ...idle(), move: 1, fire: true, kills: 999, meters: 999 }))
    session.advance()
    session.receive(first, JSON.stringify({ ...idle(), respawn: true }))
    session.advance()
    time += 10_000
    url.searchParams.set('name', 'Renamed')
    session.join(second, url, profile)
    assert.ok(row().meters > 0 && row().meters < 1)
    assert.equal(row().kills, 0)
    assert.equal(row().rifleShots, 1)
    session.sim.record(session.peers.get(second)!.id, 'trains')
    time += 50_000
    session.advance()
    assert.equal(row().playMs, 60_000)
    assert.equal(row().trains, 1)
    time += 1000
    session.leave(second)
    time += 1000
    session.leave(first)
    session.leave(first)
    assert.equal(session.timer, undefined)
    assert.equal(row().playMs, 62_000)
    assert.equal(row().name, 'Renamed')
    time += 5000
    session.join(first, url, profile)
    time += 1000
    session.leave(first)
    assert.equal(store.page('', 1).length, 1)
    assert.equal(row().playMs, 63_000)
    assert.equal(row().rifleShots, 1)
    assert.equal(row().trains, 1)
  } finally {
    clearInterval(session.timer)
  }
})

test('a failed final write still stops the room and a reconnect saves the pending totals only once', (t) => {
  const store = database()
  const session = new Session(store)
  const peer = { send() {}, close() {} }
  const url = new URL('https://haven.example/room/ocean?name=Kai')
  session.join(peer, url, profile)
  session.sim.record(session.peers.get(peer)!.id, 'drones')
  t.mock.method(console, 'error', () => {})
  const failure = t.mock.method(store, 'save', () => {
    throw new Error('Busy')
  })
  try {
    session.leave(peer)
    assert.equal(session.timer, undefined)
    failure.mock.restore()
    session.join(peer, url, profile)
    session.leave(peer)
    assert.equal(store.page('', 1)[0].drones, 1)
  } finally {
    clearInterval(session.timer)
  }
})

test('fire counts distinguish weapons, tank rockets and failed drone launches', () => {
  const s = new Simulation()
  const p = s.bodies.get(s.join('Pilot'))!
  const totals = s.stats.get(p.id)!
  Object.assign(p, { x: 0, y: 150, z: 0 })
  const fire = (weapon: number) => shoot(s, p, { ...idle(), weapon, pitch: 0.5 })
  fire(4)
  fire(1)
  fire(2)
  for (let i = 0; i < 12; i++) fire(3)
  fire(5)
  assert.equal(totals.drones, 0)
  s.join('Target')
  fire(5)
  fire(5)
  p.ride = [...s.bodies.values()].find((b) => b.kind === 'tank')!.id
  fire(1)
  assert.deepEqual(totals, {
    ...emptyTotals(),
    rifleShots: 1,
    launcherShots: 1,
    tankShots: 1,
    pipeBombs: 12,
    gravityShots: 1,
    drones: 1,
  })
})

test('player kills, deaths and NPC kills count once per life and exclude self kills', () => {
  const s = new Simulation()
  const owner = s.join('Kai')
  const victim = s.bodies.get(s.join('Pilot'))!
  victim.immune = 0
  s.hurt(victim, 100, owner)
  s.hurt(victim, 100, owner)
  s.respawn(victim, 0)
  s.hurt(victim, 100, victim.id, 'ball')
  const npc = [...s.bodies.values()].find((b) => b.kind === 'npc')!
  s.hurt(npc, 1, owner)
  s.hurt(npc, 1, owner)
  assert.equal(s.stats.get(owner)!.kills, 1)
  assert.equal(s.stats.get(owner)!.npcKills, 1)
  assert.equal(s.stats.get(victim.id)!.deaths, 2)
  assert.equal(s.stats.get(victim.id)!.kills, 0)
})

test('credit actual excavation and each leveled building once until it returns', () => {
  const s = new Simulation()
  const id = s.join('Pilot')
  const stats = s.stats.get(id)!
  s.bodies.clear()
  for (let n = 0; n < 52; n++) s.explode({ x: 0, y: ground(0, 30, s.earth), z: 30 }, 8, id)
  assert.equal(ground(0, 30, s.earth), -80)
  assert.equal(stats.depth, 80)
  assert.equal(stats.buildings, 0)
  const walls = buildingParts[0].filter((p) => p.kind === 'wall' && !p.level)
  for (const wall of walls) s.breakPart(wall, 'blast', id)
  s.resolveSupport()
  assert.equal(stats.buildings, 1)
  const strike = () => s.explode(walls[0], NUKE_BLAST, id)
  strike()
  const total = stats.buildings
  assert.ok(total > 1)
  strike()
  assert.equal(stats.buildings, total)
  s.now += BUILDING_RESET + 1
  s.restore()
  strike()
  assert.equal(stats.buildings, total * 2)
})

test('adding skins to existing profiles preserves their lifetime counters', () => {
  const db = new DatabaseSync(':memory:')
  db.exec(
    'CREATE TABLE players (id INTEGER PRIMARY KEY, browser TEXT UNIQUE, lastPlayed INTEGER, kills INTEGER)',
  )
  db.prepare('INSERT INTO players (browser, lastPlayed, kills) VALUES (?, ?, ?)').run(profile.key, 42, 9)
  const store = new PlayerStore((sql, ...args) => db.prepare(sql).all(...args))
  assert.equal(store.skin(profile.key), 0)
  store.setSkin(profile.key, 42)
  assert.equal(store.skin(profile.key), 42)
  assert.equal(db.prepare('SELECT kills FROM players WHERE browser = ?').get(profile.key)?.kills, 9)
})

test('only a manual skin change updates the profile, live tabs and observers across respawns and visits', (t) => {
  const store = database()
  const session = new Session(store)
  const url = new URL('https://haven.example/room/ocean?name=Kai')
  const scene: SceneState = { earth: new Earth(), bodies: new Map(), removed: new Map() }
  const observer = { send: (data: string) => decode(scene, JSON.parse(data)), close: () => assert.fail() }
  const first = { send: () => {}, close: () => assert.fail() }
  const tab = { ...first }
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const equip = (style: number) => {
    session.receive(first, JSON.stringify({ type: 'skin', style }))
    session.broadcast(false)
  }
  try {
    session.join(observer, url, { ...profile, key: 'other' })
    session.join(first, url, profile)
    session.join(tab, url, profile)
    const player = session.sim.bodies.get(session.peers.get(first)!.id)!
    assert.equal(player.style, 0)
    for (const invalid of [-1, 0.5, skinCount]) equip(invalid)
    assert.equal(store.skin(profile.key), 0)
    const id = randomSkin(0)
    assert.notEqual(id, 0)
    assert.notDeepEqual(playerSkin(id), playerSkin(0))
    equip(id)
    assert.equal(store.skin(profile.key), id)
    assert.equal(store.skin('other'), 0)
    for (const socket of [first, tab])
      assert.equal(scene.bodies.get(session.peers.get(socket)!.id)!.style, id)
    session.sim.respawn(player, 5)
    assert.equal(player.style, id)
    session.leave(first)
    session.leave(tab)
    now += 10_000
    url.searchParams.set('name', 'Renamed')
    session.join(first, url, profile)
    assert.equal(scene.bodies.get(session.peers.get(first)!.id)!.style, id)
    equip(0)
    assert.equal(store.skin(profile.key), 0)
  } finally {
    for (const peer of session.peers.keys()) session.leave(peer)
  }
})
