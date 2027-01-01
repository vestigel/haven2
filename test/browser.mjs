import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const launch = () =>
  chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  })
const browser = await launch(),
  mobile = await launch()
const errors = []
const origin = process.argv[2] || 'http://localhost:3000/'
const start = Date.now()
const log = (...args) => console.log((Date.now() - start) / 1000, ...args)
const load = async (touch = false, retry = false) => {
  const page = await (touch ? mobile : browser).newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 960, height: 600 },
    hasTouch: touch,
    isMobile: touch,
  })
  let checks = 0
  let attempts = 0
  if (retry) {
    await page.route('**/version.json', (route) => {
      checks++
      // A deployment may return an HTML fallback before the manifest is available.
      return route.fulfill({ contentType: 'text/html', body: '<html></html>' })
    })
    await page.routeWebSocket('**/room/**', (socket) => {
      if (++attempts === 1) return socket.close({ code: 1013 })
      // An older room may accept the browser but know only the original
      // panel IDs. It must be retried before entering the world.
      if (attempts === 2) return socket.send(JSON.stringify({ you: 1, create: [], update: [], gone: [] }))
      socket.connectToServer()
    })
  }
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.setDefaultTimeout(45000)
  const res = await page.goto(origin + (touch ? '?room=solo' : retry ? '?room=custom' : ''))
  assert.equal(res.status(), 200)
  const entry = await page.evaluate(() =>
    document.querySelector('script[src^="/assets/"]')?.getAttribute('src'),
  )
  if (entry && retry) {
    const manifest = await page.request.get(new URL('/version.json', origin).href)
    assert.equal(manifest.status(), 200)
    assert.equal((await manifest.json()).version, entry.slice(1))
  }
  assert.equal(new URL(page.url()).searchParams.has('room'), false)
  log('document loaded')
  await page.locator('#name').fill(touch ? 'Río' : retry ? 'Alex' : 'Kai')
  await page.locator('#play').click()
  await page.waitForSelector('#loading[hidden]', { state: 'attached' })
  if (retry && entry) {
    assert.ok(checks >= 2) // Check at startup and again before retrying.
    assert.equal(attempts, 3)
  }
  return page
}
try {
  const first = await load()
  log('first loaded')
  const second = await load(true)
  log('second loaded')
  for (const page of [first, second]) {
    await page.waitForSelector('#earth-rise')
    assert.match(await page.locator('#earth-rise b').textContent(), /^(10:00|[0-9]:[0-5][0-9])$/)
    assert.equal(await page.locator('#hud .logo, #hud #district').count(), 0)
    const message = await page.locator('#eliminations').evaluate((feed) => {
      const entry = document.createElement('div')
      entry.textContent = 'Killed by Kai'
      feed.prepend(entry)
      const { top } = feed.parentElement.getBoundingClientRect()
      const { bottom, right } = entry.getBoundingClientRect()
      const size = parseFloat(getComputedStyle(entry).fontSize)
      const nav = document.querySelector('nav').getBoundingClientRect()
      const overlaps = bottom > nav.top && right > nav.left
      entry.remove()
      return { top, size, overlaps }
    })
    assert.ok(message.top >= 0 && message.top < 10)
    assert.ok(message.size <= 12)
    assert.equal(message.overlaps, false)
  }
  await first.getByText('2 Online').waitFor()
  await first.locator('#online').click()
  assert.equal(await first.locator('#link').inputValue(), new URL('/', origin).href)
  assert.doesNotMatch(await first.locator('#content').textContent(), /play solo|new room/i)
  const cookie = async (page) => (await page.context().cookies()).find((c) => c.name.endsWith('haven_player'))
  const before = await cookie(second)
  assert.ok(before?.httpOnly)
  assert.notEqual(before.value, (await cookie(first)).value)
  await first.waitForFunction(() =>
    ['Río · 0 kills', 'Kai · 0 kills'].every((name) =>
      document.querySelector('#roster').textContent.includes(name),
    ),
  )
  const third = await load(false, true)
  await Promise.all([first, second, third].map((page) => page.getByText('3 Online').waitFor()))
  await first.waitForFunction(() => document.querySelector('#roster').textContent.split('\n').length === 3)
  const drone = second.locator('#slots button:nth-child(5)')
  await drone.tap()
  const target = second.locator('#weapon span')
  await second.waitForFunction(() =>
    document.querySelector('#weapon span').textContent.startsWith('Target · '),
  )
  const initial = await target.textContent()
  assert.ok(['Target · Kai', 'Target · Alex'].includes(initial))
  await drone.tap()
  await second.waitForFunction(
    (name) => document.querySelector('#weapon span').textContent === name,
    initial === 'Target · Kai' ? 'Target · Alex' : 'Target · Kai',
  )
  await drone.tap()
  await second.waitForFunction((name) => document.querySelector('#weapon span').textContent === name, initial)
  await third.close()
  await second.waitForFunction(() => document.querySelector('#weapon span').textContent === 'Target · Kai')
  await first.waitForFunction(() => document.querySelector('#roster').textContent.split('\n').length === 2)
  await first.locator('#close').click()
  log('third browser rejoined after an initial connection failure, live roster verified')
  await second.bringToFront()
  const session = await second.context().newCDPSession(second)
  const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  const stick = await second.locator('#stick').boundingBox()
  const thumb = { x: stick.x + stick.width / 2, y: stick.y + 12, id: 1 }
  const stickEngaged = () => {
    const offset = document.querySelector('#stick b').style.transform
    return !!offset && offset !== 'translate(0px, 0px)'
  }
  await touch('touchStart', [thumb])
  // Let the browser establish capture before adding the second finger.
  await second.waitForFunction(stickEngaged)
  const slot = await second.getByRole('button', { name: 'Gravity gun' }).boundingBox()
  await touch('touchStart', [thumb, { x: slot.x + slot.width / 2, y: slot.y + slot.height / 2, id: 2 }])
  await second.waitForFunction(() => document.querySelector('#weapon span').textContent === 'Gravity gun')
  assert.ok(await second.evaluate(stickEngaged))
  await touch('touchEnd', [])
  log('touch weapon switched while the stick stayed engaged')
  await second.getByRole('button', { name: 'Net Missle' }).tap()
  await second.waitForSelector('#slots button:nth-child(7).active')
  await second.getByRole('button', { name: 'Grapple gun' }).tap()
  await second.waitForSelector('#slots button:nth-child(6).active')
  await second.getByRole('button', { name: 'Pipe bomb' }).tap()
  await second.locator('#fire').tap()
  await second.waitForSelector('#remote')
  const checkViewport = async (width, height) => {
    await second.setViewportSize({ width, height })
    await second.waitForFunction(
      ([w, h]) => {
        const { width, height } = document.querySelector('#game').getBoundingClientRect()
        return (
          visualViewport.scale === 1 &&
          width === w &&
          height === h &&
          visualViewport.width === w &&
          visualViewport.height === h
        )
      },
      [width, height],
    )
    const map = await second.locator('#map').boundingBox()
    const nav = await second.locator('nav').boundingBox()
    assert.equal(map.y, nav.y)
    assert.equal(nav.y, 8)
    const controls = await second.evaluate(() =>
      [
        ...document.querySelectorAll(
          '#slots button,#stick,#use,#jump,#remote,#fire,#map,#earth-rise,nav button',
        ),
      ]
        .filter((el) => el.offsetWidth)
        .map((el) => el.getBoundingClientRect().toJSON()),
    )
    for (const [i, a] of controls.entries()) {
      assert.ok(a.left >= 0 && a.top >= 0 && a.right <= width && a.bottom <= height)
      for (const b of controls.slice(i + 1))
        assert.ok(
          a.left >= b.right || a.right <= b.left || a.top >= b.bottom || a.bottom <= b.top,
          'overlapping controls',
        )
    }
  }
  await checkViewport(390, 844)
  const fire = second.locator('#fire')
  const original = await fire.boundingBox()
  await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 })
  await second.waitForFunction(
    () =>
      visualViewport.scale === 2 &&
      document.querySelector('#game').getBoundingClientRect().width === visualViewport.width,
  )
  const zoomed = await fire.boundingBox()
  for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(zoomed[key] * 2 - original[key]) < 1)
  await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 })
  await second.touchscreen.tap(190, 420)
  await second.touchscreen.tap(190, 420)
  await checkViewport(390, 844)
  await checkViewport(812, 280)
  await checkViewport(844, 390)
  await second.locator('#remote').tap()
  await second.waitForSelector('#remote', { state: 'hidden' })
  await checkViewport(390, 844)
  log('touch remote, portrait and landscape viewports verified')
  await second.getByRole('button', { name: 'Game menu' }).tap()
  const settings = second.getByRole('button', { name: 'Settings' })
  await settings.tap()
  assert.equal(await second.locator('#bindings, #mouse-sensitivity').count(), 0)
  const sensitivity = second.locator('#settings #touch-sensitivity')
  assert.equal(await sensitivity.inputValue(), '100')
  await sensitivity.fill('175')
  await second.locator('#save').tap()
  await second.locator('#online').tap()
  assert.equal(await second.getByText(/skin tone/i).count(), 0)
  await second.getByRole('button', { name: 'Player skin' }).tap()
  const outfit = second.locator('#outfit b')
  const originalSkin = await outfit.textContent()
  await second.locator('#random').tap()
  const chosenSkin = await outfit.textContent()
  assert.notEqual(chosenSkin, originalSkin)
  await second.locator('#equip').tap()
  await second.locator('#panel').waitFor({ state: 'hidden' })
  await second.locator('#online').tap()
  await second.evaluate(() => localStorage.setItem('tone', '7'))
  // A refreshed phone can load the new client while the city still serves v2.
  let legacyJoins = 0
  const legacyInputs = []
  await second.routeWebSocket('**/room/**', (socket) => {
    assert.equal(new URL(socket.url()).searchParams.has('tone'), false)
    const server = socket.connectToServer()
    socket.onMessage((message) => {
      const input = JSON.parse(message)
      legacyInputs.push(input)
      server.send(JSON.stringify({ ...input, weapon: Math.min(6, input.weapon) }))
    })
    server.onMessage((message) => {
      const packet = JSON.parse(message)
      if (packet.you) legacyJoins++
      if (packet.layout) packet.layout = packet.layout.replace(/^v3\//, 'v2/')
      delete packet.weaponCount
      delete packet.drops
      delete packet.powers
      socket.send(JSON.stringify(packet))
    })
  })
  await Promise.all([second.waitForEvent('load'), second.locator('#rename').tap()])
  await second.getByText('2 Online').waitFor()
  await second.locator('#online').tap()
  assert.equal(await second.locator('#tones').count(), 0)
  await second.getByRole('button', { name: 'Player skin' }).tap()
  assert.equal(await outfit.textContent(), chosenSkin)
  assert.ok(await second.locator('#equip').isDisabled())
  assert.equal(before.value, (await cookie(second)).value)
  assert.equal(legacyJoins, 1)
  await second.locator('#close').tap()
  await second.locator('#menu').tap()
  await settings.tap()
  assert.equal(await sensitivity.inputValue(), '175')
  await second.locator('#close').tap()
  log('touch sensitivity and player cookie persisted through rejoin')
  await second.getByRole('button', { name: 'Net Missle' }).tap()
  await second.getByText('Net Missle · Room updating').waitFor()
  await second.locator('#fire').tap()
  await second.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  assert.ok(legacyInputs.some((i) => i.weapon === 7))
  assert.ok(!legacyInputs.some((i) => i.fire), 'slot seven must not fire the legacy grapple')
  await first.keyboard.press('2')
  await first.waitForFunction(() => document.querySelector('#weapon span').textContent === 'Launcher')
  await first.bringToFront()
  await first.mouse.click(480, 300)
  await first.waitForFunction(() => document.pointerLockElement === document.querySelector('#game'))
  await first.mouse.down()
  await first.mouse.up()
  log('launcher fired')
  await second.close()
  await first.getByText('1 Online').waitFor()
  assert.deepEqual(errors, [])
  log('left room without browser errors')
} finally {
  await Promise.all([browser.close(), mobile.close()])
}
