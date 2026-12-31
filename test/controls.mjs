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
  await page.keyboard.press('f')
  await page.waitForSelector('#remote')
  await page.keyboard.press('r')
  await until(() => inputs.some((i) => i.detonate))
  await page.waitForSelector('#remote', { state: 'hidden' })
  console.log('R triggered the remote')
  await page.keyboard.press('5')
  await page.waitForSelector('#slots button:nth-child(5).active')
  await page.keyboard.press('6')
  await page.waitForSelector('#slots button[aria-label="Grapple gun"].active')
  await page.keyboard.down('f')
  await until(() => inputs.some((i) => i.weapon === 6 && i.fire))
  await page.keyboard.up('f')
  await until(() => inputs.at(-1)?.weapon === 6 && !inputs.at(-1).fire)
  await page.getByRole('button', { name: 'Toggle sound' }).click()
  assert.equal(await page.evaluate(() => localStorage.mute), '1')
  console.log('Mouse released, drone selected, grapple trigger pressed and released, sound muted')

  const settings = async () => {
    await page.locator('#menu').click()
    await page.getByRole('button', { name: 'Settings' }).click()
  }
  await settings()
  const sensitivity = page.locator('#mouse-sensitivity')
  assert.equal(await sensitivity.inputValue(), '100')
  await sensitivity.fill('50')
  const legend = () => page.locator('#slots span').allTextContents()
  const defaults = ['1', '2', '3', '4', '5', '6']
  const remapped = ['1', 'X', '3', '4', '5', '6']
  const launcher = page.locator('#bindings button').filter({ hasText: 'Launcher' })
  await launcher.click()
  await page.keyboard.press('4')
  assert.deepEqual(await legend(), ['1', '4', '3', '2', '5', '6'])
  await launcher.click()
  await page.keyboard.press('2')
  assert.deepEqual(await legend(), defaults)
  await launcher.click()
  await page.keyboard.press('m')
  await page.keyboard.press('x')
  assert.equal(await launcher.locator('kbd').textContent(), 'X')
  assert.deepEqual(await legend(), remapped)
  await page.locator('#save').click()
  await page.keyboard.press('x')
  await page.waitForSelector('#slots button:nth-child(2).active')
  assert.equal(await page.locator('#slots button:nth-child(2) span').textContent(), 'X')
  const cookie = (await page.context().cookies()).find((c) => c.name === 'haven_settings')
  assert.ok(cookie?.expires > Date.now() / 1000)
  await page.reload()
  await page.waitForSelector('#loading[hidden]', { state: 'attached' })
  await page.keyboard.press('x')
  await page.waitForSelector('#slots button:nth-child(2).active')
  assert.deepEqual(await legend(), remapped)
  await settings()
  assert.equal(await sensitivity.inputValue(), '50')
  await page.locator('#reset').click()
  assert.deepEqual(await legend(), defaults)
  assert.equal(await sensitivity.inputValue(), '100')
  assert.equal(await launcher.locator('kbd').textContent(), '2')
  await page.locator('#close').click()
  assert.deepEqual(await legend(), remapped)
  // Closing discards the reset. At 50%, 100 mouse pixels turn the camera 0.105 radians.
  await page.keyboard.down('w')
  await until(() => inputs.at(-1)?.move === 1)
  const baseline = inputs.at(-1).yaw
  await page.locator('#game').dispatchEvent('mousemove', { movementX: 100 })
  await page.keyboard.up('w')
  await until(() => Math.abs(inputs.at(-1)?.yaw - baseline - 0.105) < 0.0001)
  assert.deepEqual(errors, [])
  console.log('Weapon keys and mouse sensitivity survive reload and unsaved changes')
} finally {
  await browser.close()
}
