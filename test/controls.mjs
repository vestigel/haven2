// Exercise the real DOM events and WebAudio graph in Chromium, including locked mouse deltas.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const origin = process.argv[2] || 'http://localhost:3000/'
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 540 } })
  page.setDefaultTimeout(60000)
  const errors = []
  page.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) console.log(m.text().slice(0, 220))
  })
  page.on('pageerror', (err) => errors.push(err.message))
  const inputs = []
  page.on('websocket', (socket) => {
    if (socket.url().includes('/room/')) socket.on('framesent', (m) => inputs.push(JSON.parse(m.payload)))
  })
  await page.addInitScript(() => {
    window.samples = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.samples.push({
        duration: this.buffer.duration,
        peak: this.buffer.getChannelData(0).reduce((max, v) => Math.max(Math.abs(v), max), 0),
      })
      return start.apply(this, args)
    }
  })
  await page.goto(origin)
  await page.locator('#name').fill('Pilot')
  await page.locator('#name').press('Enter')
  await page.waitForSelector('#loading[hidden]', { state: 'attached' })
  const cursor = (selector) => page.locator(selector).evaluate((el) => getComputedStyle(el).cursor)
  assert.equal(await page.locator('#labels').getByText('Pilot').count(), 0)
  const rect = await page.locator('#reticle').boundingBox()
  await page.mouse.move(450, 270)
  await page.mouse.click(450, 270)
  await page.waitForFunction(() => document.pointerLockElement === document.querySelector('#game'))
  console.log('Mouse captured')
  const yaw = inputs.at(-1)?.yaw ?? 0,
    pitch = inputs.at(-1)?.pitch ?? -0.157
  await page.mouse.move(610, 198)
  const until = async (fn) => {
    const started = Date.now()
    while (!fn()) {
      if (Date.now() - started > 50000)
        throw new Error('No matching input in ' + JSON.stringify(inputs.slice(-3)))
      await page.waitForTimeout(100)
    }
  }
  await until(() => inputs.some((i) => Math.abs(i.yaw - yaw) > 0.1 && Math.abs(i.pitch - pitch) > 0.04))
  assert.deepEqual(await page.locator('#reticle').boundingBox(), rect)
  console.log('Camera turned, crosshair remained fixed')
  await page.mouse.down()
  await until(() => inputs.some((i) => i.fire))
  await page.mouse.up()
  // Compare playback with the installed recording, independent of sample rate.
  const rifleDuration = await page.evaluate(async () => {
    const ctx = new AudioContext()
    const data = await (await fetch('/audio/rifle.mp3')).arrayBuffer()
    const rifle = await ctx.decodeAudioData(data)
    await ctx.close()
    return rifle.duration
  })
  await page.waitForFunction(
    (duration) => window.samples.some((s) => s.duration === duration && s.peak > 0.1),
    rifleDuration,
  )
  console.log(
    'Mouse fires while locked and the rifle recording is audible',
    await page.evaluate(() => window.samples.slice(0, 5)),
  )
  await page.evaluate(() => document.exitPointerLock())
  await page.waitForFunction(
    () => !document.pointerLockElement && getComputedStyle(document.querySelector('#game')).cursor !== 'none',
  )
  await page.keyboard.down('w')
  await until(() => inputs.some((i) => i.move === 1))
  assert.equal(await cursor('#game'), 'none')
  assert.equal(await cursor('#menu'), 'none')
  await page.keyboard.press('2')
  await until(() => inputs.some((i) => i.move === 1 && i.weapon === 2))
  await page.keyboard.down('d')
  await page.keyboard.up('w')
  assert.equal(await cursor('#menu'), 'none')
  await page.keyboard.press('m')
  await page.waitForSelector('#panel[open]')
  assert.equal(await cursor('#close'), 'pointer')
  assert.notEqual(await cursor('#game'), 'none')
  await page.keyboard.up('d')
  await page.locator('#close').click()
  await page.keyboard.down('ArrowLeft')
  assert.equal(await cursor('#game'), 'none')
  await page.keyboard.up('ArrowLeft')
  assert.equal(await cursor('#menu'), 'pointer')
  console.log('Cursor stays hidden while moving without pointer lock and returns for menus')
  await page.keyboard.press('3')
  await page.waitForSelector('#slots button:nth-child(3).active')
  await page.mouse.click(450, 270)
  await page.waitForFunction(() => document.pointerLockElement === document.querySelector('#game'))
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForSelector('#remote')
  await page.keyboard.press('r')
  await until(() => inputs.some((i) => i.detonate))
  await page.waitForSelector('#remote', { state: 'hidden' })
  console.log('R triggered the remote')
  await page.keyboard.press('5')
  await page.waitForSelector('#slots button:nth-child(5).active')
  await page.keyboard.press('7')
  await page.waitForSelector('#slots button[aria-label="Net Missle"].active')
  await page.keyboard.press('6')
  await page.waitForSelector('#slots button[aria-label="Grapple gun"].active')
  await page.mouse.down()
  await until(() => inputs.some((i) => i.weapon === 6 && i.fire))
  await page.mouse.up()
  await until(() => inputs.at(-1)?.weapon === 6 && !inputs.at(-1).fire)
  await page.evaluate(() => document.exitPointerLock())
  await page.waitForFunction(() => !document.pointerLockElement)
  assert.equal(await page.getByRole('button', { name: 'Toggle sound' }).count(), 0)
  console.log('Mouse released, drone selected, grapple trigger pressed and released')

  const settings = async () => {
    await page.locator('#menu').click()
    assert.deepEqual(await page.locator('#content button').allTextContents(), ['Settings', 'Player skin'])
    await page.getByRole('button', { name: 'Settings' }).click()
  }
  await settings()
  const sensitivity = page.locator('#mouse-sensitivity')
  assert.equal(await sensitivity.inputValue(), '100')
  await sensitivity.fill('50')
  assert.equal(await page.locator('#tips, #slots span').count(), 0)
  const binding = (action) => page.locator('[data-binding="' + action + '"]')
  const shortcut = (action) => binding(action).locator('kbd').textContent()
  const assign = async (action, key) => {
    await binding(action).click()
    await page.keyboard.press(key)
  }
  await assign('weapon2', 'm')
  assert.equal(await shortcut('map'), '2')
  assert.equal(await shortcut('weapon2'), 'M')
  await assign('weapon3', 'w')
  assert.equal(await shortcut('forward'), '3')
  assert.equal(await binding('fire').count(), 0)
  await assign('weapon1', 'f')
  await assign('menu', 'p')
  await assign('jump', 'j')
  await assign('use', 'u')
  await assign('detonate', 'v')
  await page.locator('#save').click()
  await page.keyboard.press('m')
  const launcher = page.locator('#slots button:nth-child(2)')
  await page.waitForSelector('#slots button:nth-child(2).active')
  assert.equal(await launcher.getAttribute('title'), 'Launcher (M)')
  assert.equal(await page.locator('#remote kbd').textContent(), 'V')
  await page.keyboard.press('2')
  await page.waitForSelector('#panel[open] canvas')
  await page.keyboard.press('2')
  await page.waitForSelector('#panel', { state: 'hidden' })
  await page.keyboard.press('w')
  await page.waitForSelector('#slots button:nth-child(3).active')
  await page.keyboard.down('3')
  await until(() => inputs.at(-1)?.move === 1 && inputs.at(-1).weapon === 3)
  await page.keyboard.up('3')
  await page.keyboard.down('j')
  await until(() => inputs.at(-1)?.brake)
  await page.keyboard.up('j')
  await page.keyboard.press('f')
  await until(() => inputs.at(-1)?.weapon === 1)
  assert.equal(inputs.at(-1).fire, false)
  const cookie = (await page.context().cookies()).find((c) => c.name === 'haven_settings')
  assert.ok(cookie?.expires > Date.now() / 1000)
  await page.reload()
  await page.waitForSelector('#loading[hidden]', { state: 'attached' })
  await page.keyboard.press('m')
  await page.waitForSelector('#slots button:nth-child(2).active')
  assert.equal(await launcher.getAttribute('title'), 'Launcher (M)')
  await page.keyboard.press('p')
  await page.getByRole('button', { name: 'Settings' }).click()
  assert.equal(await sensitivity.inputValue(), '50')
  assert.equal(await shortcut('use'), 'U')
  assert.equal(await shortcut('forward'), '3')
  await page.locator('#reset').click()
  assert.equal(await sensitivity.inputValue(), '100')
  assert.equal(await shortcut('weapon2'), '2')
  assert.equal(await shortcut('forward'), 'W')
  await page.locator('#close').click()
  assert.equal(await launcher.getAttribute('title'), 'Launcher (M)')
  // Closing discards the reset. At 50%, 100 mouse pixels turn the camera 0.105 radians.
  await page.keyboard.down('3')
  await until(() => inputs.at(-1)?.move === 1)
  const baseline = inputs.at(-1).yaw
  await page.locator('#game').dispatchEvent('mousemove', { movementX: 100 })
  await page.keyboard.up('3')
  await until(() => Math.abs(inputs.at(-1)?.yaw - baseline - 0.105) < 0.0001)
  assert.deepEqual(errors, [])
  console.log('Weapon keys and mouse sensitivity survive reload and unsaved changes')
} finally {
  await browser.close()
}
